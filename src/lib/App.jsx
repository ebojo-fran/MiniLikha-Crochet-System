
import { useEffect } from 'react'
import { supabase } from './supabaseClient'

function App() {
  useEffect(() => {
    async function testConnection() {
      const { data, error } = await supabase
        .from('test_connection')
        .select('*')

      if (error) {
        console.error('Supabase error:', error.message)
      } else {
        console.log('Supabase connected!', data)
      }
    }

    testConnection()
  }, [])

  return (
    <h1>Supabase Connection Test</h1>
  )
}

export default App
