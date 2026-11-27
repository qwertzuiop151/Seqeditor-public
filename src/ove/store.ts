// Verbatim four-reducer OVE Redux store (RESEARCH §Q2, source-verified from
// ove-react-demo-repo). OVE will not mount without this exact reducer shape +
// middleware set:
//   - `form` (redux-form): required or OVE's property/annotation dialogs throw
//   - `tg_modalState` (@teselagen/ui): hosts OVE's modal dialogs
//   - `VectorEditor` (@teselagen/ove vectorEditorReducer): the editor's own state slice
//   - `thunk` + `vectorEditorMiddleware`: BOTH required middleware
import { applyMiddleware, combineReducers, compose, createStore } from 'redux'
import { reducer as form } from 'redux-form'
import { tg_modalState } from '@teselagen/ui'
import { vectorEditorReducer as VectorEditor, vectorEditorMiddleware } from '@teselagen/ove'
import thunk from 'redux-thunk'

const store = createStore(
  combineReducers({ form, tg_modalState, VectorEditor: VectorEditor() }),
  undefined,
  compose(applyMiddleware(thunk, vectorEditorMiddleware)),
)

export default store
