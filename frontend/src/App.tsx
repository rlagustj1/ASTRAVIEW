import { useState } from 'react'
import { Route, Routes } from 'react-router-dom'
import Splash from './components/Splash'
import { VIEW_ENABLED } from './lib/flags'
import Book from './pages/Book'
import ComingSoon from './pages/ComingSoon'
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
        {VIEW_ENABLED ? (
          <>
            <Route path="/view" element={<Difficulty />} />
            <Route path="/view/interview" element={<Interview />} />
            <Route path="/view/report/:sessionId" element={<Report />} />
          </>
        ) : (
          <Route path="/view/*" element={<ComingSoon />} />
        )}
        <Route path="/book" element={<Book />} />
        <Route path="/book/:entryId" element={<Entry />} />
        <Route path="*" element={<Home />} />
      </Routes>
    </>
  )
}
