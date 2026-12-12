import { useEffect, useRef, useState } from 'react'
import socket from './socket'
import './App.css'

function App() {
  const [session, setSession] = useState(null)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [users, setUsers] = useState([])
  const [selectedUser, setSelectedUser] = useState('')
  const [unreadCounts, setUnreadCounts] = useState({})
  const [message, setMessage] = useState('')
  const [conversations, setConversations] = useState({})
  const [isConnected, setIsConnected] = useState(false)
  const [error, setError] = useState('')
  const selectedUserRef = useRef('')

  useEffect(() => {
    if (!session) return

    socket.auth = { token: session.token }
    socket.connect()

    const handleReceiveMessage = (data) => {
      const peer = data.username === session.username ? data.to : data.username
      setConversations((current) => ({
        ...current,
        [peer]: [...(current[peer] || []), data],
      }))

      if (data.username !== session.username && peer !== selectedUserRef.current) {
        setUnreadCounts((current) => ({
          ...current,
          [peer]: (current[peer] || 0) + 1,
        }))
      }
    }

    const handleConnectionError = () => {
      setIsConnected(false)
      setError('Unable to connect to the chat server. Please try again.')
    }

    const handleConnect = () => {
      setIsConnected(true)
      setError('')
    }

    const handleDisconnect = () => setIsConnected(false)

    socket.on('receive_message', handleReceiveMessage)
    socket.on('connect', handleConnect)
    socket.on('disconnect', handleDisconnect)
    socket.on('connect_error', handleConnectionError)

    return () => {
      socket.off('receive_message', handleReceiveMessage)
      socket.off('connect', handleConnect)
      socket.off('disconnect', handleDisconnect)
      socket.off('connect_error', handleConnectionError)
      socket.disconnect()
    }
  }, [session])

  const handleLogin = async (event) => {
    event.preventDefault()
    setError('')

    try {
      const response = await fetch('http://localhost:3000/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: username.trim(), password }),
      })
      const data = await response.json()

      if (!response.ok) {
        setError(data.error || 'Unable to log in.')
        return
      }

      setUsers(data.users)
      setSelectedUser(data.users[0] || '')
      selectedUserRef.current = data.users[0] || ''
      setSession({ username: data.username, token: data.token })
      setPassword('')
    } catch {
      setError('Unable to reach the chat server. Please try again.')
    }
  }

  const handleSendMessage = (event) => {
    event.preventDefault()
    if (!message.trim() || !selectedUser || !socket.connected) return

    socket.emit('send_message', { to: selectedUser, message: message.trim() })
    setMessage('')
  }

  if (!session) {
    return (
      <main className="login-page">
        <form className="login-card" onSubmit={handleLogin}>
          <div className="brand-mark" aria-hidden="true">C</div>
          <p className="eyebrow">WELCOME BACK</p>
          <h1>Sign in to chat</h1>
          <p className="login-description">Log in to start a private conversation.</p>
          <label htmlFor="username">Username</label>
          <input
            id="username"
            autoComplete="username"
            placeholder="Enter your username"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            required
          />
          <label htmlFor="password">Password</label>
          <input
            id="password"
            type="password"
            autoComplete="current-password"
            placeholder="Enter your password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
          {error && <p className="error-message" role="alert">{error}</p>}
          <button className="primary-button login-button" type="submit">Sign in</button>
        </form>
      </main>
    )
  }

  const activeMessages = conversations[selectedUser] || []

  return (
    <main className="chat-app">
      <header className="topbar">
        <a className="app-brand" href="/" aria-label="Chat home">
          <span className="brand-mark" aria-hidden="true">C</span>
          <span>Connect</span>
        </a>
        <div className="current-user">
          <span className="avatar">{session.username.charAt(0).toUpperCase()}</span>
          <span>{session.username}</span>
        </div>
      </header>

      <div className="chat-layout">
        <aside className="user-sidebar">
          <div className="sidebar-heading">
            <h2>Messages</h2>
            <span className="user-count">{users.length}</span>
          </div>
          <p className="sidebar-caption">YOUR CONVERSATIONS</p>
          <nav className="user-list" aria-label="Users">
            {users.map((user) => (
              <button
                className={`user-item${selectedUser === user ? ' selected' : ''}`}
                key={user}
                onClick={() => {
                  selectedUserRef.current = user
                  setSelectedUser(user)
                  setUnreadCounts((current) => ({ ...current, [user]: 0 }))
                }}
                type="button"
              >
                <span className="avatar">{user.charAt(0).toUpperCase()}</span>
                <span className="user-item-name">{user}</span>
                {unreadCounts[user] > 0 && (
                  <span className="unread-badge" aria-label={`${unreadCounts[user]} unread messages`}>
                    {unreadCounts[user] > 99 ? '99+' : unreadCounts[user]}
                  </span>
                )}
                <span className="online-indicator" aria-label="Available" />
              </button>
            ))}
            {users.length === 0 && <p className="empty-users">No other users are available.</p>}
          </nav>
          <div className="sidebar-footer">
            <span className="status-dot" />
            {isConnected ? 'Connected' : 'Connecting…'}
          </div>
        </aside>

        <section className="conversation" aria-label="Conversation">
          {selectedUser ? (
            <>
              <header className="conversation-header">
                <span className="avatar">{selectedUser.charAt(0).toUpperCase()}</span>
                <div>
                  <h2>{selectedUser}</h2>
                  <p><span className="status-dot" /> Available</p>
                </div>
              </header>
              <div className="message-list" aria-live="polite">
                {activeMessages.length === 0 ? (
                  <div className="empty-conversation">
                    <span className="empty-chat-icon" aria-hidden="true">✦</span>
                    <h3>Your conversation with {selectedUser}</h3>
                    <p>Send a message to get things started.</p>
                  </div>
                ) : activeMessages.map((item, index) => {
                  const isMine = item.username === session.username
                  return (
                    <div className={`message-row${isMine ? ' mine' : ''}`} key={`${item.username}-${index}`}>
                      <div className="message-bubble">
                        {!isMine && <span className="message-sender">{item.username}</span>}
                        <p>{item.message}</p>
                      </div>
                    </div>
                  )
                })}
              </div>
              <form className="message-composer" onSubmit={handleSendMessage}>
                <input
                  aria-label={`Message ${selectedUser}`}
                  placeholder={`Message ${selectedUser}…`}
                  value={message}
                  onChange={(event) => setMessage(event.target.value)}
                />
                <button className="primary-button send-button" type="submit" disabled={!message.trim() || !isConnected}>
                  Send <span aria-hidden="true">↗</span>
                </button>
              </form>
              {error && <p className="error-message connection-error" role="alert">{error}</p>}
            </>
          ) : (
            <div className="empty-conversation no-selection">
              <span className="empty-chat-icon" aria-hidden="true">✦</span>
              <h3>No conversations yet</h3>
              <p>There are no other registered users to chat with.</p>
            </div>
          )}
        </section>
      </div>
    </main>
  )
}

export default App
