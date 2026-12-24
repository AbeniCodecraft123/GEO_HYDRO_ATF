import { useEffect, useRef, useState } from 'react'
import { askDocuments } from '../api/client.js'

const STARTERS = [
  'What conditions favour serpentinization?',
  'How does radiolysis produce hydrogen?',
  'What can stop hydrogen from being preserved underground?',
]

export default function AskPanel({ backendUp }) {
  const [messages, setMessages] = useState([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const endRef = useRef(null)

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' })
  }, [messages, busy])

  async function send(question) {
    const q = question.trim()
    if (!q || busy) return
    setMessages((m) => [...m, { role: 'user', text: q }])
    setText('')
    setBusy(true)
    try {
      const { answer, sources } = await askDocuments(q)
      setMessages((m) => [...m, { role: 'assistant', text: answer, sources }])
    } catch (err) {
      setMessages((m) => [
        ...m,
        {
          role: 'error',
          text:
            'The evidence explorer did not answer. Start the backend and check VITE_API_BASE_URL in your .env file.',
          detail: err instanceof Error ? err.message : String(err),
        },
      ])
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="panel-body ask">
      <h2 className="panel-title">Ask the documents</h2>
      <p className="fine">
        Answers come only from the approved set of public papers and reports, and each one points to its source.
        Check the source before relying on an answer.
      </p>

      {!backendUp && (
        <p className="notice notice-info">The backend is not connected yet, so questions cannot be answered.</p>
      )}

      <div className="thread" aria-live="polite">
        {messages.length === 0 && (
          <div className="empty">
            <p className="empty-lead">Ask about the geology.</p>
            <ul className="starters">
              {STARTERS.map((s) => (
                <li key={s}>
                  <button type="button" className="starter" onClick={() => send(s)} disabled={busy}>
                    {s}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {messages.map((m, i) => (
          <div key={i} className={`msg msg-${m.role}`}>
            <p className="msg-text">{m.text}</p>
            {m.detail && <p className="fine">Detail: {m.detail}</p>}
            {m.sources && m.sources.length > 0 && (
              <div className="sources">
                <p className="sources-title">Sources</p>
                <ol>
                  {m.sources.map((s, j) => (
                    <li key={j}>
                      {s.url ? (
                        <a href={s.url} target="_blank" rel="noreferrer">{s.title || s.url}</a>
                      ) : (
                        <span>{s.title || 'Untitled source'}</span>
                      )}
                      {s.page ? `, page ${s.page}` : ''}
                      {s.snippet && <q className="snippet">{s.snippet}</q>}
                    </li>
                  ))}
                </ol>
              </div>
            )}
            {m.role === 'assistant' && (!m.sources || m.sources.length === 0) && (
              <p className="notice">This answer came back without sources. Do not rely on it.</p>
            )}
          </div>
        ))}
        {busy && <p className="muted">Reading the documents…</p>}
        <div ref={endRef} />
      </div>

      <form
        className="ask-form"
        onSubmit={(e) => {
          e.preventDefault()
          send(text)
        }}
      >
        <label className="sr-only" htmlFor="ask-input">Your question</label>
        <textarea
          id="ask-input"
          rows={2}
          value={text}
          placeholder="Type a question about hydrogen geology"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              send(text)
            }
          }}
        />
        <button type="submit" className="btn btn-primary" disabled={busy || !text.trim()}>
          Ask
        </button>
      </form>
    </div>
  )
}
