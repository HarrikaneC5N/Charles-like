import express from 'express';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { Server } from 'socket.io';

const app = express();
const server = createServer(app);
const io = new Server(server);
const rooms = {};
const emptyRoomTimers = {};

const __dirname = dirname(fileURLToPath(import.meta.url));
const allowedRoundLimits = ['10', '15', '20', '25', 'infinite'];

app.use(express.static(join(__dirname, 'public')));

app.get('/', (req, res) => {
    res.sendFile(join(__dirname, '/public/index.html'));
});

function generateRoomCode(length = 4) {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    let code = '';

    for (let i = 0; i < length; i++) {
        code += chars.charAt(
            Math.floor(Math.random() * chars.length)
        );
    }

    return code;
}

function generateUniqueRoomCode() {
    let roomCode = generateRoomCode();

    while (rooms[roomCode]) {
        roomCode = generateRoomCode();
    }

    return roomCode;
}

function cleanText(value, maxLength) {
    if (typeof value !== 'string') {
        return '';
    }

    return value.trim().slice(0, maxLength);
}

function cleanRoomCode(value) {
    return cleanText(value, 4).toUpperCase();
}

function sendRoomPlayers(roomCode) {
    if (!rooms[roomCode]) {
        return;
    }

    io.to(roomCode).emit(
        'room:players',
        rooms[roomCode].players
    );
}

function getPublicRooms() {
    return Object.values(rooms)
        .filter((room) => {
            const isWaiting = !Object.hasOwn(room, 'status')
                || room.status === 'waiting';

            return room.isPublic === true
                && isWaiting
                && room.players.length > 0;
        })
        .map((room) => {
            const host = room.players.find(
                player => player.id === room.hostId
            );

            return {
                code: room.code,
                roomName: room.roomName,
                playersCount: room.players.length,
                roundLimit: room.roundLimit,
                hostName: host?.username || '',
            };
        });
}

function notifyPublicRoomsUpdated() {
    io.emit('rooms:updated');
}

function cancelEmptyRoomDeletion(roomCode) {
    if (!emptyRoomTimers[roomCode]) {
        return;
    }

    clearTimeout(emptyRoomTimers[roomCode]);
    delete emptyRoomTimers[roomCode];
}

function scheduleEmptyRoomDeletion(roomCode) {
    cancelEmptyRoomDeletion(roomCode);

    emptyRoomTimers[roomCode] = setTimeout(() => {
        if (rooms[roomCode] && rooms[roomCode].players.length === 0) {
            delete rooms[roomCode];
            notifyPublicRoomsUpdated();
        }

        delete emptyRoomTimers[roomCode];
    }, 30000);
}

// ecouter les connexions des clients
io.on('connection', (socket) => {
    console.log('user ' + socket.id + ' connected');

    // ecouter les evenements de connexion des utilisateurs
    socket.on('user:join', (username) => {
        // stocker le nom d'utilisateur dans la session du socket
        socket.username = username;
        io.emit('user:joined', username);
    });



    // ecouter les messages envoyes par les clients
    socket.on('chat:message', (msg,) => {
        io.emit('chat:message', {
            msg: msg,
            username: socket.username || 'Anonymous',
        });
    });

    socket.on('rooms:list', () => {
        socket.emit('rooms:list', getPublicRooms());
    });

    socket.on('room:create', (data) => {
        const username = cleanText(data?.username, 24);
        const roomName = cleanText(data?.roomName, 40) || 'Blind Test Room';
        const roundLimit = String(data?.roundLimit || '10');
        const isPublic = Boolean(data?.isPublic);

        if (!username) {
            socket.emit('room:error', 'Pseudo obligatoire');
            return;
        }

        if (!allowedRoundLimits.includes(roundLimit)) {
            socket.emit('room:error', 'Nombre de rounds invalide');
            return;
        }

        const roomCode = generateUniqueRoomCode();

        socket.join(roomCode);

        socket.username = username;
        socket.currentRoom = roomCode;

        rooms[roomCode] = {

            code: roomCode,

            roomName,

            roundLimit,

            isPublic,

            hostId: socket.id,

            players: [
                {
                    id: socket.id,
                    username,
                    score: 0,
                }
            ]
        };

        socket.emit('room:created', roomCode);
        sendRoomPlayers(roomCode);
        notifyPublicRoomsUpdated();
    });

    socket.on('room:join', (data) => {
        const username = cleanText(data?.username, 24);
        const roomCode = cleanRoomCode(data?.roomCode);
        const fromPublicList = data?.fromPublicList === true;

        if (!username) {
            socket.emit('room:error', 'Pseudo obligatoire');
            return;
        }

        if (!/^[A-Z0-9]{4}$/.test(roomCode)) {
            socket.emit('room:error', 'Code de room invalide');
            return;
        }

        if (!rooms[roomCode]) {
            socket.emit('room:error', 'Room introuvable');
            return;
        }

        if (
            fromPublicList
            && (
                rooms[roomCode].isPublic !== true
                || (
                    Object.hasOwn(rooms[roomCode], 'status')
                    && rooms[roomCode].status !== 'waiting'
                )
            )
        ) {
            socket.emit(
                'room:error',
                'Cette partie n’est plus publique ou a déjà commencé'
            );
            return;
        }

        cancelEmptyRoomDeletion(roomCode);
        socket.join(roomCode);

        socket.username = username;
        socket.currentRoom = roomCode;

        const alreadyInRoom = rooms[roomCode].players.some(
            player => player.id === socket.id
        );

        if (!alreadyInRoom) {
            rooms[roomCode].players.push({
                id: socket.id,
                username,
                score: 0,
            });
        }

        socket.emit('room:joined', roomCode);
        sendRoomPlayers(roomCode);
        notifyPublicRoomsUpdated();
    });

    socket.on('room:leave', () => {
        const roomCode = socket.currentRoom;

        if (!roomCode || !rooms[roomCode]) {
            return;
        }

        rooms[roomCode].players = rooms[roomCode].players.filter(
            player => player.id !== socket.id
        );

        socket.leave(roomCode);
        socket.currentRoom = null;

        if (rooms[roomCode].players.length === 0) {
            delete rooms[roomCode];
            cancelEmptyRoomDeletion(roomCode);
            notifyPublicRoomsUpdated();
            return;
        }

        if (rooms[roomCode].hostId === socket.id) {
            rooms[roomCode].hostId = rooms[roomCode].players[0].id;
        }

        sendRoomPlayers(roomCode);
        notifyPublicRoomsUpdated();
    });

    socket.on('disconnect', () => {
        const roomCode = socket.currentRoom;

        if (roomCode && rooms[roomCode]) {
            rooms[roomCode].players = rooms[roomCode].players.filter(
                player => player.id !== socket.id
            );

            if (rooms[roomCode].players.length === 0) {
                scheduleEmptyRoomDeletion(roomCode);
                notifyPublicRoomsUpdated();
            } else {
                if (rooms[roomCode].hostId === socket.id) {
                    rooms[roomCode].hostId = rooms[roomCode].players[0].id;
                }

                sendRoomPlayers(roomCode);
                notifyPublicRoomsUpdated();
            }
        }

        console.log('user ' + socket.id + ' disconnected');
    });
});

server.listen(3000, () => {
    console.log('server running at http://localhost:3000');
});
