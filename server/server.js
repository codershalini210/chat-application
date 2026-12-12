const crypto = require('crypto');
const express = require('express');
const http = require('http');
const cors = require('cors');
const { Server } = require('socket.io');

const users = require('./user.json');
if (
    !Array.isArray(users) ||
    users.some((user) => typeof user.username !== 'string' || typeof user.pwd !== 'string') ||
    new Set(users.map((user) => user.username)).size !== users.length
) {
    throw new Error('server/user.json must contain unique usernames and passwords.');
}

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
    cors: {
        origin: '*'
    }
});
const PORT = process.env.PORT || 3000;
const tokens = new Map();

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.post('/api/login', (req, res) => {
    const { username, password } = req.body;
    const user = users.find((entry) => entry.username === username && entry.pwd === password);

    if (!user) {
        return res.status(401).json({ error: 'Incorrect username or password.' });
    }

    const token = crypto.randomBytes(32).toString('hex');
    tokens.set(token, user.username);
    res.json({
        token,
        username: user.username,
        users: users.filter((entry) => entry.username !== user.username).map((entry) => entry.username)
    });
});

io.use((socket, next) => {
    const username = tokens.get(socket.handshake.auth.token);
    if (!username) {
        return next(new Error('Authentication required.'));
    }

    socket.data.username = username;
    next();
});

io.on('connection', (socket) => {
    const username = socket.data.username;
    socket.join(`user:${username}`);

    socket.on('send_message', (data) => {
        if (
            !data ||
            typeof data.to !== 'string' ||
            typeof data.message !== 'string' ||
            !data.message.trim() ||
            data.message.length > 2000 ||
            data.to === username ||
            !users.some((user) => user.username === data.to)
        ) {
            return;
        }

        io.to(`user:${username}`).to(`user:${data.to}`).emit('receive_message', {
            username,
            to: data.to,
            message: data.message.trim()
        });
    });
});

server.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
});
