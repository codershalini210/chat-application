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

    const relayCallEvent = (eventName, data, payloadName) => {
        if (
            !data ||
            typeof data.to !== 'string' ||
            data.to === username ||
            !users.some((user) => user.username === data.to)
        ) {
            return;
        }

        const payload = { from: username };
        if (payloadName) payload[payloadName] = data[payloadName];
        io.to(`user:${data.to}`).emit(eventName, payload);
    };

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

    socket.on('call_offer', (data) => {
        if (!data || !data.offer || data.offer.type !== 'offer' || typeof data.offer.sdp !== 'string') {
            return;
        }
        relayCallEvent('call_offer', data, 'offer');
    });

    socket.on('call_answer', (data) => {
        if (!data || !data.answer || data.answer.type !== 'answer' || typeof data.answer.sdp !== 'string') {
            return;
        }
        relayCallEvent('call_answer', data, 'answer');
    });

    socket.on('call_ice_candidate', (data) => {
        if (!data || !data.candidate || typeof data.candidate !== 'object') {
            return;
        }
        relayCallEvent('call_ice_candidate', data, 'candidate');
    });

    socket.on('call_decline', (data) => {
        relayCallEvent('call_decline', data);
    });

    socket.on('call_end', (data) => {
        relayCallEvent('call_end', data);
    });
});

server.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
});
