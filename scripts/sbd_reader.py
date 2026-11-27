#!/usr/bin/env python
"""sbd_reader.py — standalone reader for DNASTAR SeqBuilder `.sbd` binary files.

Self-contained CLI tool (no dependency on the SeqEditor repo). Reverse-engineered
parser, ground-truth-verified against pDC128 (51/51 features). Ported from
SeqEditor's src/io/sbdBinary.ts / backend/sbd_binary.py.

Usage:
    python sbd_reader.py FILE.sbd                 # JSON (features + metadata, no sequence)
    python sbd_reader.py FILE.sbd --seq           # JSON including the full sequence
    python sbd_reader.py FILE.sbd --genbank       # GenBank text (needs biopython)
    python sbd_reader.py FILE.sbd --summary       # human-readable table

Output coords are 1-based inclusive (GenBank convention). An origin-spanning feature
has wraps=true and end < start (it covers start..len and 1..end). strand: 1=fwd, -1=rev.
Per-feature colors are NOT recoverable from the .sbd binary and are not emitted.
"""
import argparse
import json
import re
import sys

_SIG = b"\x00\x65\x00\x00\x00\x00"
_REC_SIG = re.compile(re.escape(_SIG) + rb"(.)", re.DOTALL)
_TYPE_OFFSET = 267
_COORD_OFFSET = 394

# Richer qualifier extraction (from sbdBinary.ts, issue #10 hardened): accept only real
# INSDC/tool qualifier keys and reject binary-noise values, so we surface gene/product/
# codon_start/note/translation/... — not just /note — without phantom qualifiers.
_QUAL_RE = re.compile(r'/([A-Za-z_]+)=("[^"]*"|[^\r\n\x00/]*)')
_INTERNAL_QUALS = {"current", "dnas_title"}
_ACCEPTED_QUALS = {
    "allele", "anticodon", "bound_moiety", "citation", "clone", "clone_lib", "codon_start",
    "compare", "db_xref", "direction", "EC_number", "estimated_length", "exception", "experiment",
    "frequency", "function", "gap_type", "gene", "gene_synonym", "inference", "label",
    "linkage_evidence", "locus_tag", "map", "mobile_element_type", "mod_base", "ncRNA_class",
    "note", "number", "old_locus_tag", "operon", "organism", "partial", "phenotype", "product",
    "protein_id", "pseudo", "pseudogene", "recombination_class", "regulatory_class", "replace",
    "ribosomal_slippage", "rpt_family", "rpt_type", "rpt_unit_range", "rpt_unit_seq", "satellite",
    "standard_name", "tag_peptide", "translation", "transl_except", "transl_table", "trans_splicing",
    "ApEinfo_fwdcolor", "ApEinfo_revcolor", "ApEinfo_label", "ApEinfo_graphicformat",
}
_CTRL_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]")


def _extract_raw_seq(data: bytes) -> str:
    marker = b"Written by SeqBuilder"
    v = data.find(marker)
    if v == -1:
        return ""
    pos = v + len(marker)
    m = re.search(rb"\d+\.\d+[\d.]*", data[pos:])
    if m:
        pos += m.end()
    nuc = "ACGTNacgtn"
    while pos < len(data) and chr(data[pos]) not in nuc:
        pos += 1
    out = []
    while pos < len(data) and chr(data[pos]) in nuc:
        out.append(chr(data[pos]).upper())
        pos += 1
    return "".join(out)


def _read_label(data: bytes, sig: int) -> str:
    ln = data[sig + 6]
    if ln == 0:
        return ""
    raw = data[sig + 7:sig + 7 + ln]
    if len(raw) < ln or not all(32 <= b < 127 for b in raw):
        return ""
    return raw.decode("latin1")


def _read_type(data: bytes, sig: int) -> str:
    p = sig + _TYPE_OFFSET
    out = bytearray()
    while p < len(data) and data[p] and 32 <= data[p] < 127:
        out.append(data[p])
        p += 1
    return out.decode("latin1")


def _read_coords(data: bytes, sig: int) -> tuple:
    p = sig + _COORD_OFFSET
    return int.from_bytes(data[p:p + 4], "big"), int.from_bytes(data[p + 4:p + 8], "big")


def _read_qualifiers(span: bytes) -> dict:
    text = span.decode("latin1")
    out: dict = {}
    for key, val in _QUAL_RE.findall(text):
        if key in _INTERNAL_QUALS or key not in _ACCEPTED_QUALS:
            continue
        v = val[1:-1] if val.startswith('"') and val.endswith('"') else val
        if _CTRL_RE.search(v):
            continue
        v = v.strip()
        if not v or (key == "note" and v.lower().startswith("color:")):
            continue
        out.setdefault(key, []).append(v)
    return out


def _find_records(data: bytes) -> list:
    return [m.start() for m in _REC_SIG.finditer(data) if _read_label(data, m.start())]


def parse_sbd(data: bytes, filename: str) -> dict:
    """Parse .sbd bytes -> {name, circular, length, sequence, features:[...]}.

    Raises ValueError if nothing decodable is found (never a silent partial success).
    """
    seq = _extract_raw_seq(data)
    if not seq:
        raise ValueError("No sequence run found — is this a SeqBuilder .sbd? "
                         "If so, export it as GenBank from SeqBuilder instead.")
    seq_len = len(seq)
    sigs = _find_records(data)
    if not sigs:
        raise ValueError("No feature records decoded from the .sbd binary.")

    stem = filename.rsplit(".", 1)[0] if "." in filename else filename
    stem = stem.replace("\\", "/").rsplit("/", 1)[-1]
    circular = False
    features = []
    for i, sig in enumerate(sigs):
        label = _read_label(data, sig)
        ftype = _read_type(data, sig) or "misc_feature"
        a, b = _read_coords(data, sig)
        if a <= b:
            start, end, strand = a, b, 1
        else:
            start, end, strand = b, a, -1
        wraps = end > seq_len
        if wraps:
            circular = True
            end_out = end - seq_len
        else:
            end_out = end
        span_end = sigs[i + 1] if i + 1 < len(sigs) else len(data)
        quals = _read_qualifiers(data[sig:span_end])
        feat = {
            "name": label,
            "type": ftype,
            "start": start,       # 1-based inclusive
            "end": end_out,       # 1-based inclusive (< start when wraps)
            "strand": strand,     # 1=fwd, -1=rev
            "forward": strand == 1,
            "wraps": wraps,
        }
        if quals:
            feat["qualifiers"] = quals
        features.append(feat)

    features.sort(key=lambda f: (f["start"], f["end"]))
    return {"name": stem, "circular": circular, "length": seq_len, "sequence": seq, "features": features}


def to_genbank(parsed: dict) -> str:
    from Bio.Seq import Seq
    from Bio.SeqRecord import SeqRecord
    from Bio.SeqFeature import SeqFeature, FeatureLocation, CompoundLocation
    from Bio import SeqIO
    import io as _io
    n = parsed["length"]
    rec = SeqRecord(Seq(parsed["sequence"]), id=parsed["name"][:16], name=parsed["name"][:16],
                    description=parsed["name"])
    rec.annotations["molecule_type"] = "DNA"
    rec.annotations["topology"] = "circular" if parsed["circular"] else "linear"
    feats = []
    for f in parsed["features"]:
        quals = {"label": [f["name"]]}
        quals.update(f.get("qualifiers", {}))
        if f["wraps"]:
            loc = CompoundLocation([
                FeatureLocation(f["start"] - 1, n, strand=f["strand"]),
                FeatureLocation(0, f["end"], strand=f["strand"]),
            ])
        else:
            loc = FeatureLocation(f["start"] - 1, f["end"], strand=f["strand"])
        feats.append(SeqFeature(loc, type=f["type"], qualifiers=quals))
    rec.features = feats
    buf = _io.StringIO()
    SeqIO.write(rec, buf, "genbank")
    return buf.getvalue()


def summary(parsed: dict) -> str:
    lines = [
        f"File     : {parsed['name']}",
        f"Topology : {'circular' if parsed['circular'] else 'linear'}",
        f"Length   : {parsed['length']} bp",
        f"Features : {len(parsed['features'])}",
        "",
        f"{'Name':<28} {'Type':<16} {'Start':>7} {'End':>7} {'Str':>3}",
        "-" * 66,
    ]
    for f in parsed["features"]:
        strand = "+" if f["forward"] else "-"
        wrap = " (origin)" if f["wraps"] else ""
        lines.append(f"{f['name'][:28]:<28} {f['type'][:16]:<16} {f['start']:>7} {f['end']:>7} {strand:>3}{wrap}")
    return "\n".join(lines)


def main() -> int:
    ap = argparse.ArgumentParser(description="Read a DNASTAR SeqBuilder .sbd binary (features + sequence).")
    ap.add_argument("file", help="path to the .sbd file")
    g = ap.add_mutually_exclusive_group()
    g.add_argument("--json", action="store_true", help="JSON output (default)")
    g.add_argument("--genbank", action="store_true", help="GenBank text (requires biopython)")
    g.add_argument("--summary", action="store_true", help="human-readable table")
    ap.add_argument("--seq", action="store_true", help="include the full sequence in JSON output")
    args = ap.parse_args()

    try:
        with open(args.file, "rb") as fh:
            data = fh.read()
        parsed = parse_sbd(data, args.file)
    except (OSError, ValueError) as e:
        print(f"error: {e}", file=sys.stderr)
        return 1

    if args.genbank:
        try:
            sys.stdout.write(to_genbank(parsed))
        except ImportError:
            print("error: --genbank needs biopython (pip install biopython). Use --json instead.", file=sys.stderr)
            return 1
    elif args.summary:
        print(summary(parsed))
    else:
        out = dict(parsed)
        if not args.seq:
            out.pop("sequence", None)
        print(json.dumps(out, indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
