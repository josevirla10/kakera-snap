import '../../lib/noBrowserMenus'
import React from 'react'
import ReactDOM from 'react-dom/client'
import { Pin } from './Pin'
import { Ruler } from './Ruler'
import { Protractor } from './Protractor'
import { RecorderControl } from './RecorderControl'
import { RecordFrame } from './RecordFrame'

// One page for all small tool windows; Rust opens it as tools.html?kind=<tool>.
const kind = new URLSearchParams(window.location.search).get('kind')

const view = (() => {
  switch (kind) {
    case 'pin': return <Pin />
    case 'ruler': return <Ruler />
    case 'protractor': return <Protractor />
    case 'recorder': return <RecorderControl />
    case 'frame': return <RecordFrame />
    default: return null
  }
})()

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>{view}</React.StrictMode>,
)
