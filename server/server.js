const express = require('express');
const app = express();      
const http =require('http')
const cors = require('cors');
const { Server } = require('socket.io');
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
const server = http.createServer(app)
const io = new Server(server, {
    cors: {
        origin: '*'
    }
});
const PORT = process.env.PORT || 3000;
io.on('connection', (socket) => {
    console.log('a user connected');
    socket.on('send_message', (data) => {
        
        // socket.broadcast.emit('receive_message', data);
        io.emit('receive_message', data);
    }
    )


});
server.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
})