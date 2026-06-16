import express from 'express';
import { createServer } from 'node:https';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { Server } from 'socket.io';

const app = express();
const rooms = {};
const emptyRoomTimers = {};
const port = Number(process.env.PORT) || 3000;

const __dirname = dirname(fileURLToPath(import.meta.url));
const httpsOptions = {
    key: readFileSync(join(__dirname, 'certs', 'server.key')),
    cert: readFileSync(join(__dirname, 'certs', 'server.crt')),
};
const server = createServer(httpsOptions, app);
const io = new Server(server);
const allowedRoundLimits = ['10', '15', '20', '25', 'infinite'];
const gameCards = JSON.parse(
    readFileSync(join(__dirname, 'data', 'game-cards.json'), 'utf8')
);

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

function normalizeUsername(value) {
    return cleanText(value, 24).toLocaleLowerCase('fr');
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

function shuffleItems(items) {
    const shuffled = [...items];

    for (let i = shuffled.length - 1; i > 0; i--) {
        const randomIndex = Math.floor(Math.random() * (i + 1));
        [shuffled[i], shuffled[randomIndex]] = [
            shuffled[randomIndex],
            shuffled[i]
        ];
    }

    return shuffled;
}

function getRandomItem(items) {
    return items[Math.floor(Math.random() * items.length)];
}

function getRandomItems(items, count) {
    return shuffleItems(items).slice(0, count);
}

function buildPublicGameState(room) {
    const currentSinger = room.players.find(
        player => player.id === room.game.currentSingerId
    );

    return {
        status: room.game.status,
        roomName: room.roomName,
        hostId: room.hostId,
        currentRound: room.game.currentRound,
        roundLimit: room.game.roundLimit,
        currentSingerId: room.game.currentSingerId,
        currentSingerName: currentSinger?.username || '',
        voiceActiveSingerId: room.voice.activeSingerId,
        players: room.players.map((player) => ({
            id: player.id,
            username: player.username,
            score: player.score || 0,
        })),
    };
}

function sendGameState(roomCode) {
    const room = rooms[roomCode];

    if (!room) {
        return;
    }

    io.to(roomCode).emit('game:state', buildPublicGameState(room));
}

function sendPrivateCard(socketId, room) {
    if (!socketId || !room.game.currentCard) {
        return;
    }

    io.to(socketId).emit('game:private-card', room.game.currentCard);
}

function stopVoice(roomCode, reason = '') {
    const room = rooms[roomCode];

    if (!room || !room.voice.activeSingerId) {
        return;
    }

    room.voice.activeSingerId = null;
    io.to(roomCode).emit('voice:stop', { reason });
}

function finishGame(roomCode, message = '') {
    const room = rooms[roomCode];

    if (!room || room.game.status === 'finished') {
        return;
    }

    stopVoice(roomCode, 'La partie est terminée.');
    room.status = 'finished';
    room.game.status = 'finished';
    room.game.currentSingerId = null;
    room.game.currentCard = null;

    const ranking = [...room.players]
        .sort((a, b) => b.score - a.score)
        .map((player) => ({
            id: player.id,
            username: player.username,
            score: player.score,
        }));

    sendGameState(roomCode);
    io.to(roomCode).emit('game:finished', {
        status: 'finished',
        message,
        winner: ranking[0] || null,
        ranking,
    });
    notifyPublicRoomsUpdated();
}

function startNextTurn(roomCode) {
    const room = rooms[roomCode];

    if (!room || room.game.status !== 'playing') {
        return;
    }

    stopVoice(roomCode, 'Le tour est terminé.');

    if (room.players.length < 2) {
        finishGame(
            roomCode,
            'La partie est terminée car il reste moins de deux joueurs.'
        );
        return;
    }

    const activePlayerIds = new Set(
        room.players.map(player => player.id)
    );

    room.game.turnOrder = room.game.turnOrder.filter(
        playerId => activePlayerIds.has(playerId)
    );

    if (room.game.turnOrder.length === 0) {
        finishGame(roomCode, 'Aucun joueur disponible.');
        return;
    }

    const roundLimit = room.game.roundLimit === 'infinite'
        ? Infinity
        : Number(room.game.roundLimit);

    if (room.game.currentRound >= roundLimit) {
        finishGame(roomCode);
        return;
    }

    room.game.currentTurnIndex %= room.game.turnOrder.length;

    const singerId =
        room.game.turnOrder[room.game.currentTurnIndex];

    room.game.currentTurnIndex =
        (room.game.currentTurnIndex + 1)
        % room.game.turnOrder.length;
    room.game.currentRound += 1;
    room.game.currentSingerId = singerId;
    room.game.currentCard = {
        lyricsCard: getRandomItem(gameCards.lyricsCards),
        melodyOptions: getRandomItems(gameCards.songTitles, 3),
    };

    sendGameState(roomCode);
    sendPrivateCard(singerId, room);
}

function getPublicRooms() {
    return Object.values(rooms)
        .filter((room) => {
            const isWaiting = room.status === 'waiting';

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
        const playerToken = cleanText(data?.playerToken, 100);
        const roomName = cleanText(data?.roomName, 40) || 'Blind Test Room';
        const roundLimit = String(data?.roundLimit || '10');
        const isPublic = Boolean(data?.isPublic);

        if (!username) {
            socket.emit('room:error', 'Pseudo obligatoire');
            return;
        }

        if (!playerToken) {
            socket.emit('room:error', 'Identifiant joueur manquant');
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

            status: 'waiting',

            hostId: socket.id,

            hostUsername: username,

            players: [
                {
                    id: socket.id,
                    playerToken,
                    username,
                    score: 0,
                }
            ],

            game: {
                status: 'waiting',
                currentRound: 0,
                roundLimit,
                turnOrder: [],
                currentTurnIndex: 0,
                currentSingerId: null,
                currentCard: null,
            },

            voice: {
                activeSingerId: null,
            }
        };

        socket.emit('room:created', roomCode);
        sendRoomPlayers(roomCode);
        notifyPublicRoomsUpdated();
    });

    socket.on('room:join', (data) => {
        const username = cleanText(data?.username, 24);
        const playerToken = cleanText(data?.playerToken, 100);
        const roomCode = cleanRoomCode(data?.roomCode);
        const fromPublicList = data?.fromPublicList === true;

        if (!username) {
            socket.emit('room:error', 'Pseudo obligatoire');
            return;
        }

        if (!playerToken) {
            socket.emit('room:error', 'Identifiant joueur manquant');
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

        const room = rooms[roomCode];
        const normalizedUsername = normalizeUsername(username);
        const existingPlayer = room.players.find(
            player => player.playerToken === playerToken
        );
        const usernameAlreadyUsed = room.players.some(
            player =>
                player.playerToken !== playerToken
                && normalizeUsername(player.username) === normalizedUsername
        );

        if (usernameAlreadyUsed) {
            socket.emit(
                'room:error',
                'Ce pseudo est déjà utilisé dans cette partie.'
            );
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

        if (
            !room.hostId
            && (
                room.hostUsername === username
                || room.players.length === 0
            )
        ) {
            room.hostId = socket.id;
            room.hostUsername = username;
        }

        if (existingPlayer) {
            const previousSocketId = existingPlayer.id;

            existingPlayer.id = socket.id;
            existingPlayer.username = username;

            if (room.hostId === previousSocketId) {
                room.hostId = socket.id;
            }

            room.game.turnOrder = room.game.turnOrder.map(
                playerId =>
                    playerId === previousSocketId ? socket.id : playerId
            );

            if (room.game.currentSingerId === previousSocketId) {
                room.game.currentSingerId = socket.id;
            }

            if (room.voice.activeSingerId === previousSocketId) {
                stopVoice(
                    roomCode,
                    'Le chanteur a changé de connexion.'
                );
            }

            const previousSocket = io.sockets.sockets.get(previousSocketId);

            if (previousSocket && previousSocketId !== socket.id) {
                previousSocket.currentRoom = null;
                previousSocket.leave(roomCode);
                previousSocket.disconnect(true);
            }
        } else {
            room.players.push({
                id: socket.id,
                playerToken,
                username,
                score: 0,
            });
        }

        socket.emit('room:joined', roomCode);
        sendRoomPlayers(roomCode);
        sendGameState(roomCode);

        if (
            room.game.currentSingerId === socket.id
            && room.game.currentCard
        ) {
            sendPrivateCard(socket.id, room);
        }

        notifyPublicRoomsUpdated();
    });

    socket.on('game:start', (data) => {
        const roomCode = cleanRoomCode(
            data?.roomCode || socket.currentRoom
        );
        const room = rooms[roomCode];

        if (!room) {
            socket.emit('game:error', {
                message: 'Room introuvable.'
            });
            return;
        }

        if (socket.currentRoom !== roomCode) {
            socket.emit('game:error', {
                message: 'Tu ne fais pas partie de cette room.'
            });
            return;
        }

        if (socket.id !== room.hostId) {
            socket.emit('game:error', {
                message: 'Seul le host peut lancer la partie.'
            });
            return;
        }

        if (room.game.status !== 'waiting') {
            socket.emit('game:error', {
                message: 'La partie a déjà été lancée.'
            });
            return;
        }

        if (room.players.length < 2) {
            socket.emit('game:error', {
                message: 'Il faut au moins deux joueurs pour commencer.'
            });
            return;
        }

        room.status = 'playing';
        room.game.status = 'playing';
        room.game.currentRound = 0;
        room.game.currentTurnIndex = 0;
        room.game.currentSingerId = null;
        room.game.currentCard = null;
        room.game.turnOrder = shuffleItems(
            room.players.map(player => player.id)
        );

        notifyPublicRoomsUpdated();
        startNextTurn(roomCode);
    });

    socket.on('game:award-point', (data) => {
        const roomCode = cleanRoomCode(
            data?.roomCode || socket.currentRoom
        );
        const winnerId = cleanText(data?.winnerId, 100);
        const room = rooms[roomCode];

        if (!room) {
            socket.emit('game:error', {
                message: 'Room introuvable.'
            });
            return;
        }

        if (room.game.status !== 'playing') {
            socket.emit('game:error', {
                message: 'La partie n’est pas en cours.'
            });
            return;
        }

        if (socket.id !== room.game.currentSingerId) {
            socket.emit('game:error', {
                message: 'Seul le chanteur actuel peut attribuer le point.'
            });
            return;
        }

        if (winnerId === room.game.currentSingerId) {
            socket.emit('game:error', {
                message: 'Le chanteur ne peut pas s’attribuer un point.'
            });
            return;
        }

        const winner = room.players.find(
            player => player.id === winnerId
        );

        if (!winner) {
            socket.emit('game:error', {
                message: 'Le joueur sélectionné n’est plus dans la room.'
            });
            return;
        }

        winner.score += 1;
        room.game.currentCard = null;
        sendRoomPlayers(roomCode);
        startNextTurn(roomCode);
    });

    socket.on('voice:start', (data) => {
        const roomCode = cleanRoomCode(
            data?.roomCode || socket.currentRoom
        );
        const room = rooms[roomCode];

        if (!room) {
            socket.emit('voice:error', {
                message: 'Room introuvable.'
            });
            return;
        }

        if (
            socket.currentRoom !== roomCode
            || !room.players.some(player => player.id === socket.id)
        ) {
            socket.emit('voice:error', {
                message: 'Tu ne fais pas partie de cette room.'
            });
            return;
        }

        if (room.game.status !== 'playing') {
            socket.emit('voice:error', {
                message: 'La partie n’est pas en cours.'
            });
            return;
        }

        if (socket.id !== room.game.currentSingerId) {
            socket.emit('voice:error', {
                message: 'Seul le chanteur actuel peut activer son micro.'
            });
            return;
        }

        room.voice.activeSingerId = socket.id;
        io.to(roomCode).emit('voice:start', {
            singerId: socket.id,
            singerName: socket.username || '',
        });
    });

    socket.on('voice:stop', (data) => {
        const roomCode = cleanRoomCode(
            data?.roomCode || socket.currentRoom
        );
        const room = rooms[roomCode];

        if (!room || room.voice.activeSingerId !== socket.id) {
            socket.emit('voice:error', {
                message: 'Tu ne peux pas couper ce flux vocal.'
            });
            return;
        }

        stopVoice(roomCode, 'Le chanteur a coupé son micro.');
    });

    socket.on('voice:offer', (data) => {
        const roomCode = cleanRoomCode(
            data?.roomCode || socket.currentRoom
        );
        const targetId = cleanText(data?.targetId, 100);
        const room = rooms[roomCode];

        if (
            !room
            || room.game.status !== 'playing'
            || room.voice.activeSingerId !== socket.id
            || socket.currentRoom !== roomCode
        ) {
            socket.emit('voice:error', {
                message: 'Signal vocal refusé.'
            });
            return;
        }

        if (
            targetId === socket.id
            || !room.players.some(player => player.id === targetId)
        ) {
            socket.emit('voice:error', {
                message: 'Destinataire vocal invalide.'
            });
            return;
        }

        io.to(targetId).emit('voice:offer', {
            fromId: socket.id,
            description: data?.description,
        });
    });

    socket.on('voice:answer', (data) => {
        const roomCode = cleanRoomCode(
            data?.roomCode || socket.currentRoom
        );
        const targetId = cleanText(data?.targetId, 100);
        const room = rooms[roomCode];

        if (
            !room
            || room.game.status !== 'playing'
            || socket.currentRoom !== roomCode
            || targetId !== room.voice.activeSingerId
            || !room.players.some(player => player.id === socket.id)
        ) {
            socket.emit('voice:error', {
                message: 'Réponse vocale refusée.'
            });
            return;
        }

        io.to(targetId).emit('voice:answer', {
            fromId: socket.id,
            description: data?.description,
        });
    });

    socket.on('voice:ice-candidate', (data) => {
        const roomCode = cleanRoomCode(
            data?.roomCode || socket.currentRoom
        );
        const targetId = cleanText(data?.targetId, 100);
        const room = rooms[roomCode];

        if (
            !room
            || room.game.status !== 'playing'
            || socket.currentRoom !== roomCode
        ) {
            return;
        }

        const senderIsPlayer = room.players.some(
            player => player.id === socket.id
        );
        const targetIsPlayer = room.players.some(
            player => player.id === targetId
        );
        const signalInvolvesSinger =
            socket.id === room.voice.activeSingerId
            || targetId === room.voice.activeSingerId;

        if (!senderIsPlayer || !targetIsPlayer || !signalInvolvesSinger) {
            return;
        }

        io.to(targetId).emit('voice:ice-candidate', {
            fromId: socket.id,
            candidate: data?.candidate,
        });
    });

    socket.on('room:leave', () => {
        const roomCode = socket.currentRoom;

        if (!roomCode || !rooms[roomCode]) {
            return;
        }

        const room = rooms[roomCode];
        const wasCurrentSinger =
            room.game.currentSingerId === socket.id;

        if (room.voice.activeSingerId === socket.id) {
            stopVoice(roomCode, 'Le chanteur a quitté la room.');
        }

        room.players = room.players.filter(
            player => player.id !== socket.id
        );
        room.game.turnOrder = room.game.turnOrder.filter(
            playerId => playerId !== socket.id
        );

        socket.leave(roomCode);
        socket.currentRoom = null;

        if (room.players.length === 0) {
            delete rooms[roomCode];
            cancelEmptyRoomDeletion(roomCode);
            notifyPublicRoomsUpdated();
            return;
        }

        if (room.hostId === socket.id) {
            room.hostId = room.players[0].id;
            room.hostUsername = room.players[0].username;
        }

        sendRoomPlayers(roomCode);

        if (room.game.status === 'playing') {
            if (room.players.length < 2) {
                finishGame(
                    roomCode,
                    'La partie est terminée car il reste moins de deux joueurs.'
                );
            } else if (wasCurrentSinger) {
                room.game.currentCard = null;
                startNextTurn(roomCode);
            } else {
                sendGameState(roomCode);
            }
        } else {
            sendGameState(roomCode);
        }

        notifyPublicRoomsUpdated();
    });

    socket.on('disconnect', () => {
        const roomCode = socket.currentRoom;

        if (roomCode && rooms[roomCode]) {
            const room = rooms[roomCode];
            const wasCurrentSinger =
                room.game.currentSingerId === socket.id;

            if (room.voice.activeSingerId === socket.id) {
                stopVoice(roomCode, 'Le chanteur s’est déconnecté.');
            }

            room.players = room.players.filter(
                player => player.id !== socket.id
            );
            room.game.turnOrder = room.game.turnOrder.filter(
                playerId => playerId !== socket.id
            );

            if (room.players.length === 0) {
                room.hostId = null;
                room.game.currentSingerId = null;
                room.game.currentCard = null;
                scheduleEmptyRoomDeletion(roomCode);
                notifyPublicRoomsUpdated();
            } else {
                if (room.hostId === socket.id) {
                    room.hostId = room.players[0].id;
                    room.hostUsername = room.players[0].username;
                }

                sendRoomPlayers(roomCode);

                if (room.game.status === 'playing') {
                    if (room.players.length < 2) {
                        finishGame(
                            roomCode,
                            'La partie est terminée car il reste moins de deux joueurs.'
                        );
                    } else if (wasCurrentSinger) {
                        room.game.currentCard = null;
                        startNextTurn(roomCode);
                    } else {
                        sendGameState(roomCode);
                    }
                } else {
                    sendGameState(roomCode);
                }

                notifyPublicRoomsUpdated();
            }
        }

        console.log('user ' + socket.id + ' disconnected');
    });
});

server.listen(port, () => {
    console.log(`server running at https://localhost:${port}`);
});
