import { useState } from 'react'
import { Route, Routes } from 'react-router-dom'
import Splash from './components/Splash'
import Book from './pages/Book'
import Difficulty from './pages/Difficulty'
import Entry from './pages/Entry'
import Home from './pages/Home'
import Interview from './pages/Interview'
import Report from './pages/Report'
import Setup from './pages/Setup'

export default function App() {
  const [splashDone, setSplashDone] = useState(false)

  return (
    <>
      {!splashDone && <Splash onDone={() => setSplashDone(true)} />}
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/setup" element={<Setup />} />
        <Route path="/view" element={<Difficulty />} />
        <Route path="/view/interview" element={<Interview />} />
        <Route path="/view/report/:sessionId" element={<Report />} />
        <Route path="/book" element={<Book />} />
        <Route path="/book/:entryId" element={<Entry />} />
        <Route path="*" element={<Home />} />
      </Routes>
    </>
  )
}
