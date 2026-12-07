import { useEffect } from 'react'

function App() {
  useEffect(() => {
    window.location.replace('/HTML/ProductManagement.html')
  }, [])

  return (
    <main style={{ padding: '2rem', fontFamily: 'sans-serif' }}>
      <p>
        Redirecting to{' '}
        <a href="/HTML/ProductManagement.html">Product Management</a>...
      </p>
    </main>
  )
}

export default App