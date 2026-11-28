import { createRoot } from 'react-dom/client'
import App from './lib/App.jsx'

const rootElement = document.getElementById('root')

if (!rootElement) {
  throw new Error('The app root element was not found.')
}

createRoot(rootElement).render(<App />)
