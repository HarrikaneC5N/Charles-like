# Blind Test multijoueur

Petit jeu multijoueur en temps réel construit avec Node.js, Express,
Socket.IO et du JavaScript natif.

Un joueur crée une partie et devient le host. Les autres joueurs peuvent
rejoindre la room avec son code. Pendant chaque manche, un chanteur reçoit
une carte secrète contenant une parole et trois propositions d'airs connus.
Il chante hors de l'application, puis attribue le point au joueur qui a
trouvé la bonne réponse.

## Technologies

- Node.js
- Express
- Socket.IO
- HTML, CSS et JavaScript natif
- Données conservées en mémoire, sans base de données

## Lancer le projet

Depuis le dossier du projet :

```powershell
cd D:\XAMPP\htdocs\code\live_chat_try
node server.js
```

L'application est ensuite disponible sur :

```text
https://localhost:3000
```

Le port peut être changé avec la variable d'environnement `PORT` :

```powershell
$env:PORT=3100
node server.js
```

## HTTPS et test sur téléphone

Le microphone du navigateur fonctionne uniquement sur `localhost` ou via
HTTPS. Le serveur utilise donc les certificats présents dans `certs/`.

Pour générer les certificats locaux :

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\generate-https-certs.ps1
```

Le certificat généré accepte :

- `https://localhost:3000` sur le PC ;
- `https://192.168.1.92:3000` depuis le réseau local.

Si l'adresse IP du PC change :

```powershell
powershell -ExecutionPolicy Bypass `
    -File .\scripts\generate-https-certs.ps1 `
    -LocalIp 192.168.1.50
```

Pour que le téléphone accepte réellement le micro, transférer
`certs/local-ca.crt` sur celui-ci et l'installer comme autorité de
certification de confiance. Sur iOS, il faut ensuite activer explicitement
la confiance complète dans les réglages des certificats.

Ne jamais partager ou committer les fichiers `.key`.

Les dépendances sont déjà déclarées dans `package.json`. Si le dossier
`node_modules` n'existe pas sur une nouvelle copie du projet :

```powershell
npm install
```

## Fonctionnement général

### Créer une partie

1. Ouvrir la page `Créer une partie`.
2. Choisir un pseudo et un nom de room.
3. Sélectionner le nombre de manches.
4. Choisir si la room est publique ou privée.
5. Valider pour obtenir un code unique de quatre caractères.

Le créateur devient le host de la partie.

### Rejoindre une partie

Un joueur peut :

- saisir manuellement un code depuis `join_game.html` ;
- ouvrir la liste des parties publiques ;
- cliquer sur `Rejoindre` pour arriver sur la page de join avec le code
  automatiquement prérempli.

Le pseudo est conservé dans `localStorage` pour simplifier les prochaines
connexions.

Dans une même room, deux joueurs ne peuvent pas utiliser le même pseudo.
La comparaison ignore les majuscules et les espaces placés autour du pseudo.

### Liste des parties publiques

La liste affiche uniquement les rooms :

- déclarées publiques ;
- encore en attente ;
- contenant au moins un joueur.

La liste se rafraîchit lorsqu'une room est créée, rejointe, quittée ou
lancée. Les parties privées et les parties déjà commencées ne sont pas
affichées.

### Déroulement d'une partie

1. Le host attend qu'au moins deux joueurs soient connectés.
2. Seul le host peut cliquer sur `Lancer la partie`.
3. Le serveur mélange l'ordre de passage des joueurs.
4. À chaque manche, un chanteur est sélectionné.
5. Seul ce chanteur reçoit une carte secrète :
   - une carte de paroles ;
   - trois titres différents avec leurs artistes.
6. Les autres joueurs voient uniquement le nom du chanteur actuel.
7. Après avoir chanté, le chanteur attribue le point à un autre joueur.
8. Le serveur ajoute le point et démarre la manche suivante.
9. À la dernière manche, le classement et le gagnant sont affichés.

Le chanteur ne peut pas s'attribuer un point à lui-même.

Pendant son tour, il peut également activer son microphone. Les autres
joueurs l'entendent automatiquement avec WebRTC et ne peuvent pas activer
leur propre micro.

## Données des cartes

Les cartes sont stockées dans :

```text
data/game-cards.json
```

Ce fichier est lu uniquement par `server.js`. Il se trouve volontairement
hors du dossier `public` afin qu'un joueur ne puisse pas télécharger toutes
les cartes depuis son navigateur.

Le serveur n'envoie la carte courante qu'au socket du chanteur avec
`game:private-card`. Elle n'est jamais incluse dans l'état public envoyé à
toute la room.

## Événements Socket.IO principaux

### Rooms

- `room:create` : crée une nouvelle room.
- `room:created` : confirme sa création et renvoie son code.
- `room:join` : rejoint une room existante.
- `room:joined` : confirme le join.
- `room:leave` : quitte volontairement la room.
- `room:players` : met à jour la liste des joueurs et leurs scores.
- `room:error` : signale une erreur de création ou de connexion.
- `rooms:list` : demande ou reçoit la liste des rooms publiques.
- `rooms:updated` : indique aux listes ouvertes de se rafraîchir.

### Jeu

- `game:start` : demande le lancement de la partie.
- `game:state` : diffuse l'état public du jeu.
- `game:private-card` : envoie la carte uniquement au chanteur.
- `game:award-point` : attribue un point au joueur sélectionné.
- `game:finished` : diffuse le classement final.
- `game:error` : signale une action de jeu refusée.

Les validations importantes sont réalisées côté serveur : identité du host,
nombre de joueurs, état de la partie, identité du chanteur et présence du
gagnant sélectionné dans la room.

## Gestion des déconnexions

Lorsqu'un joueur quitte :

- il est retiré de la liste ;
- l'ordre des tours est mis à jour ;
- un nouveau host est choisi si nécessaire ;
- le tour suivant démarre si le chanteur s'est déconnecté ;
- la partie se termine proprement s'il reste moins de deux joueurs.

Une room vide après une déconnexion est conservée brièvement pour permettre
la reconnexion provoquée par un changement de page, puis elle est supprimée.

## Structure du projet

```text
live_chat_try/
|-- data/
|   `-- game-cards.json
|-- public/
|   |-- create_game.html
|   |-- index.html
|   |-- join_game.html
|   |-- list_games.html
|   |-- room.html
|   |-- rules.html
|   `-- styles.css
|-- package.json
|-- package-lock.json
|-- README.md
`-- server.js
```

## Limites actuelles

- Les rooms et les scores sont uniquement conservés en mémoire.
- Un redémarrage du serveur supprime toutes les parties.
- Il n'existe pas encore de compte utilisateur ou d'authentification.
- Le chant et les réponses se déroulent hors de l'application.
- Le mode `Sans limite` doit être arrêté en quittant la room.

## Test manuel conseillé

1. Lancer le serveur.
2. Créer une room publique dans un premier onglet.
3. Vérifier sa présence dans `list_games.html`.
4. La rejoindre depuis un second onglet avec un autre pseudo.
5. Vérifier que seul le host peut lancer la partie.
6. Lancer la partie.
7. Vérifier que seul le chanteur voit la carte secrète.
8. Attribuer un point à l'autre joueur.
9. Vérifier la mise à jour du score et le changement de chanteur.
10. Continuer jusqu'à l'affichage du classement final.
