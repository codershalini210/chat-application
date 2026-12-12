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
  const [callError, setCallError] = useState('')
  const [callStatus, setCallStatus] = useState('idle')
  const [callUser, setCallUser] = useState('')
  const [incomingCall, setIncomingCall] = useState(null)
  const [localStream, setLocalStream] = useState(null)
  const [remoteStream, setRemoteStream] = useState(null)
  const [isMicrophoneEnabled, setIsMicrophoneEnabled] = useState(true)
  const [isCameraEnabled, setIsCameraEnabled] = useState(true)
  const selectedUserRef = useRef('')
  const callStatusRef = useRef('idle')
  const callUserRef = useRef('')
  const incomingOfferRef = useRef(null)
  const peerConnectionRef = useRef(null)
  const localStreamRef = useRef(null)
  const queuedCandidatesRef = useRef([])
  const localVideoRef = useRef(null)
  const remoteVideoRef = useRef(null)

  const updateCallStatus = (status) => {
    callStatusRef.current = status
    setCallStatus(status)
  }

  const cleanupCall = () => {
    if (peerConnectionRef.current) {
      peerConnectionRef.current.ontrack = null
      peerConnectionRef.current.onicecandidate = null
      peerConnectionRef.current.onconnectionstatechange = null
      peerConnectionRef.current.close()
      peerConnectionRef.current = null
    }

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => track.stop())
      localStreamRef.current = null
    }

    setLocalStream(null)
    setRemoteStream(null)
    setIncomingCall(null)
    setIsMicrophoneEnabled(true)
    setIsCameraEnabled(true)
    incomingOfferRef.current = null
    queuedCandidatesRef.current = []
    callUserRef.current = ''
    setCallUser('')
    updateCallStatus('idle')
  }

  const createPeerConnection = (peerUsername) => {
    const connection = new RTCPeerConnection({
      iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
    })
    peerConnectionRef.current = connection

    localStreamRef.current.getTracks().forEach((track) => {
      connection.addTrack(track, localStreamRef.current)
    })

    connection.ontrack = (event) => {
      if (event.streams[0]) setRemoteStream(event.streams[0])
    }
    connection.onicecandidate = (event) => {
      if (event.candidate && socket.connected) {
        socket.emit('call_ice_candidate', {
          to: peerUsername,
          candidate: event.candidate,
        })
      }
    }
    connection.onconnectionstatechange = () => {
      if (connection.connectionState === 'connected') {
        updateCallStatus('connected')
      } else if (connection.connectionState === 'failed') {
        setCallError('The video call could not connect. Please try again.')
        cleanupCall()
      }
    }

    return connection
  }

  const addQueuedCandidates = async (connection) => {
    const candidates = queuedCandidatesRef.current
    queuedCandidatesRef.current = []
    for (const candidate of candidates) {
      await connection.addIceCandidate(new RTCIceCandidate(candidate))
    }
  }

  const startVideoCall = async () => {
    if (!selectedUser || !socket.connected || callStatusRef.current !== 'idle') return

    setCallError('')
    callUserRef.current = selectedUser
    setCallUser(selectedUser)
    updateCallStatus('outgoing')

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true })
      if (callStatusRef.current !== 'outgoing') {
        stream.getTracks().forEach((track) => track.stop())
        return
      }

      localStreamRef.current = stream
      setLocalStream(stream)
      const connection = createPeerConnection(selectedUser)
      const offer = await connection.createOffer()
      await connection.setLocalDescription(offer)
      if (!socket.connected) throw new Error('The chat server disconnected.')
      socket.emit('call_offer', { to: selectedUser, offer: connection.localDescription })
    } catch (callFailure) {
      cleanupCall()
      setCallError(callFailure.message || 'Unable to start the video call.')
    }
  }

  const acceptVideoCall = async () => {
    const call = incomingOfferRef.current
    if (!call || callStatusRef.current !== 'incoming') return

    updateCallStatus('connecting')
    setCallError('')

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true })
      if (callStatusRef.current !== 'connecting') {
        stream.getTracks().forEach((track) => track.stop())
        return
      }

      localStreamRef.current = stream
      setLocalStream(stream)
      const connection = createPeerConnection(call.from)
      await connection.setRemoteDescription(new RTCSessionDescription(call.offer))
      await addQueuedCandidates(connection)
      const answer = await connection.createAnswer()
      await connection.setLocalDescription(answer)
      if (!socket.connected) throw new Error('The chat server disconnected.')
      socket.emit('call_answer', { to: call.from, answer: connection.localDescription })
    } catch (callFailure) {
      if (socket.connected) socket.emit('call_end', { to: call.from })
      cleanupCall()
      setCallError(callFailure.message || 'Unable to accept the video call.')
    }
  }

  const endVideoCall = () => {
    if (callUserRef.current && socket.connected) {
      socket.emit('call_end', { to: callUserRef.current })
    }
    cleanupCall()
  }

  const toggleMicrophone = () => {
    const nextEnabled = !isMicrophoneEnabled
    localStreamRef.current?.getAudioTracks().forEach((track) => {
      track.enabled = nextEnabled
    })
    setIsMicrophoneEnabled(nextEnabled)
  }

  const toggleCamera = () => {
    const nextEnabled = !isCameraEnabled
    localStreamRef.current?.getVideoTracks().forEach((track) => {
      track.enabled = nextEnabled
    })
    setIsCameraEnabled(nextEnabled)
  }

  useEffect(() => {
    if (localVideoRef.current) localVideoRef.current.srcObject = localStream
  }, [localStream])

  useEffect(() => {
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = remoteStream
  }, [remoteStream])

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

    const handleDisconnect = () => {
      setIsConnected(false)
      if (callStatusRef.current !== 'idle') cleanupCall()
    }

    const handleCallOffer = (call) => {
      if (!call || typeof call.from !== 'string' || !call.offer) return
      if (callStatusRef.current !== 'idle') {
        socket.emit('call_decline', { to: call.from })
        return
      }

      incomingOfferRef.current = call
      callUserRef.current = call.from
      setCallUser(call.from)
      setIncomingCall({ from: call.from })
      setCallError('')
      updateCallStatus('incoming')
    }

    const handleCallAnswer = async (call) => {
      const connection = peerConnectionRef.current
      if (!call || call.from !== callUserRef.current || !connection) return
      try {
        await connection.setRemoteDescription(new RTCSessionDescription(call.answer))
        await addQueuedCandidates(connection)
        updateCallStatus('connecting')
      } catch {
        setCallError('Unable to establish the video call.')
        cleanupCall()
      }
    }

    const handleIceCandidate = async (data) => {
      if (!data || data.from !== callUserRef.current || !data.candidate) return
      const connection = peerConnectionRef.current
      if (!connection || !connection.remoteDescription) {
        queuedCandidatesRef.current.push(data.candidate)
        return
      }

      try {
        await connection.addIceCandidate(new RTCIceCandidate(data.candidate))
      } catch {
        setCallError('Unable to establish the video call connection.')
        cleanupCall()
      }
    }

    const handleCallDeclined = (call) => {
      if (call?.from !== callUserRef.current) return
      cleanupCall()
      setCallError(`${call.from} declined the video call.`)
    }

    const handleCallEnded = (call) => {
      if (call?.from !== callUserRef.current) return
      cleanupCall()
    }

    socket.on('receive_message', handleReceiveMessage)
    socket.on('connect', handleConnect)
    socket.on('disconnect', handleDisconnect)
    socket.on('connect_error', handleConnectionError)
    socket.on('call_offer', handleCallOffer)
    socket.on('call_answer', handleCallAnswer)
    socket.on('call_ice_candidate', handleIceCandidate)
    socket.on('call_decline', handleCallDeclined)
    socket.on('call_end', handleCallEnded)

    return () => {
      socket.off('receive_message', handleReceiveMessage)
      socket.off('connect', handleConnect)
      socket.off('disconnect', handleDisconnect)
      socket.off('connect_error', handleConnectionError)
      socket.off('call_offer', handleCallOffer)
      socket.off('call_answer', handleCallAnswer)
      socket.off('call_ice_candidate', handleIceCandidate)
      socket.off('call_decline', handleCallDeclined)
      socket.off('call_end', handleCallEnded)
      cleanupCall()
      socket.disconnect()
    }
  }, [session])

  const declineVideoCall = () => {
    const peer = callUserRef.current
    if (peer && socket.connected) socket.emit('call_decline', { to: peer })
    cleanupCall()
  }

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
                <button
                  className="video-call-button"
                  type="button"
                  onClick={startVideoCall}
                  disabled={!isConnected || callStatus !== 'idle'}
                  aria-label={`Start video call with ${selectedUser}`}
                >
                  <span aria-hidden="true">▣</span> Video call
                </button>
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
              {callError && <p className="error-message connection-error" role="alert">{callError}</p>}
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

      {callStatus !== 'idle' && (
        <div className="call-overlay">
          <section className="call-dialog" role="dialog" aria-modal="true" aria-label="Video call">
            <header className="call-dialog-header">
              <div>
                <p className="eyebrow">VIDEO CALL</p>
                <h2>{callUser}</h2>
              </div>
              <span className={`call-status${callStatus === 'connected' ? ' connected' : ''}`}>
                {callStatus === 'incoming' && 'Incoming call'}
                {callStatus === 'outgoing' && 'Calling…'}
                {callStatus === 'connecting' && 'Connecting…'}
                {callStatus === 'connected' && 'Connected'}
              </span>
            </header>

            {callStatus === 'incoming' ? (
              <div className="incoming-call">
                <span className="incoming-call-avatar">{callUser.charAt(0).toUpperCase()}</span>
                <p>{incomingCall?.from} is calling you</p>
                <div className="call-actions">
                  <button className="call-action-button accept-call" type="button" onClick={acceptVideoCall}>
                    Accept
                  </button>
                  <button className="call-action-button end-call" type="button" onClick={declineVideoCall}>
                    Decline
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="video-stage">
                  <div className="remote-video">
                    <video ref={remoteVideoRef} autoPlay playsInline />
                    {!remoteStream && <p>{callStatus === 'outgoing' ? 'Waiting for them to answer…' : 'Connecting video…'}</p>}
                  </div>
                  {localStream && (
                    <video className="local-video" ref={localVideoRef} autoPlay playsInline muted />
                  )}
                </div>
                <div className="call-actions">
                  <button
                    className={`call-action-button${isMicrophoneEnabled ? '' : ' disabled-control'}`}
                    type="button"
                    onClick={toggleMicrophone}
                    disabled={!localStream}
                  >
                    {isMicrophoneEnabled ? 'Mute' : 'Unmute'}
                  </button>
                  <button
                    className={`call-action-button${isCameraEnabled ? '' : ' disabled-control'}`}
                    type="button"
                    onClick={toggleCamera}
                    disabled={!localStream}
                  >
                    {isCameraEnabled ? 'Camera off' : 'Camera on'}
                  </button>
                  <button className="call-action-button end-call" type="button" onClick={endVideoCall}>
                    End call
                  </button>
                </div>
              </>
            )}
          </section>
        </div>
      )}
    </main>
  )
}

export default App
