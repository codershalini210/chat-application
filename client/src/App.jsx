import heroImg from './assets/hero.png'
import reactLogo from './assets/react.svg'
import viteLogo from './assets/vite.svg'
import socket from './socket'
import {useEffect,useState} from 'react'
// import './App.css'

function App() {
  const [message, setMessage] = useState('');
  const [username, setUsername] = useState('');
  const [messages, setMessages] = useState([]);
  useEffect(() => {
    socket.on('receive_message', (data) => {
      setMessages((prevMessages) => [...prevMessages, data]);
    });
      return () => {
            socket.off("receive_message");
        };
  },[]);
  const handleSendMessage = () => {
    if (message.trim() !== '' && username.trim() !== '') {
      const data = { username, message };
      socket.emit('send_message', data);
      // setMessages((prevMessages) => [...prevMessages, data]);
      setMessage('');
    }
  }
  return (
    <>
    <h1> Chat Application </h1>
    <div>
      <input
        type="text"
        placeholder="Enter your username"
        value={username}
        onChange={(e) => setUsername(e.target.value)}
      />
      <input
        type="text"
        placeholder="Enter your message"
        value={message}
        onChange={(e) => setMessage(e.target.value)}
      />
      <button onClick={handleSendMessage}>Send</button>
    </div>
    <div>
      <h2>Messages:</h2>
      <ul>
        {messages.map((msg, index) => (
          <li key={index}>
            <strong>{msg.username}:</strong> {msg.message}
          </li>
        ))}
      </ul>
    </div>
      </>
  )
}

export default App
