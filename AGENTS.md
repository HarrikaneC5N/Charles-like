# Instructions projet — Charles-like

## Contexte du projet

Ce projet est une application de jeu multijoueur en temps réel avec :

* Node.js ;
* Express ;
* Socket.IO ;
* WebRTC pour le vocal ;
* rooms publiques et privées ;
* système de host ;
* join par code ;
* tours de jeu ;
* chanteur actuel ;
* attribution des points ;
* classement final ;
* HTTPS local pour tester le micro.

Le jeu est un blind test / jeu de chant.

Principe :

* un host crée une room ;
* les joueurs rejoignent la room ;
* le host lance la partie ;
* un chanteur est sélectionné ;
* seul le chanteur voit la carte privée ;
* le chanteur chante hors application ou via micro ;
* le chanteur attribue ensuite le point au joueur gagnant ;
* le jeu passe au tour suivant ;
* la partie se termine selon la limite de manches ou une règle définie.

## Fichiers importants

Fichiers principaux :

* `server.js`
* `public/room.html`
* `public/create_game.html`
* `public/join_game.html`
* `public/list_games.html`
* `public/styles.css`
* `data/game-cards.json`
* `README.md`

Fichiers liés au HTTPS local :

* `certs/README.md`
* `certs/.gitkeep`
* `scripts/generate-https-certs.ps1`
* `scripts/openssl-local.cnf`

## Données de jeu

Le fichier de données principal est :

```txt
data/game-cards.json
```

Il doit être lu côté serveur.

Ne pas exposer tout le fichier au front.

Structure attendue :

```json
{
  "lyricsCards": [],
  "songTitles": []
}
```

Logique actuelle du jeu :

* le chanteur reçoit 1 carte parole ;
* le chanteur reçoit 3 airs de musique ;
* les autres joueurs ne voient pas la carte privée.

Ne jamais envoyer la carte privée complète à toute la room.

## Rooms

Les rooms sont stockées en mémoire côté serveur.

Conséquence :

* les rooms disparaissent au redémarrage du serveur ;
* les scores disparaissent au redémarrage du serveur ;
* ne pas ajouter de base de données sauf demande explicite.

Les rooms peuvent être :

* publiques ;
* privées.

Les rooms publiques sont visibles depuis la liste des parties publiques.

Les rooms privées ne doivent pas apparaître dans cette liste.

## Joueurs

Chaque joueur doit avoir :

* un `id` technique basé sur le socket ;
* un `username` pour l’affichage ;
* un score.

Règles importantes :

* ne jamais ajouter un joueur sans pseudo ;
* deux joueurs d’une même room ne doivent pas avoir le même pseudo ;
* l’unicité du pseudo doit être vérifiée côté serveur ;
* la comparaison des pseudos doit être insensible à la casse et aux espaces ;
* l’attribution des points doit utiliser l’id du joueur, pas seulement son pseudo.

## Jeu

Le host peut lancer la partie.

Seul le host peut lancer la partie.

Refuser le lancement si :

* la room n’existe pas ;
* le joueur n’est pas host ;
* la partie est déjà lancée ;
* il n’y a pas assez de joueurs.

À chaque tour :

* déterminer le chanteur actuel ;
* générer une carte privée ;
* envoyer l’état public à tous les joueurs ;
* envoyer la carte privée uniquement au chanteur.

Les autres joueurs doivent voir seulement :

* la manche actuelle ;
* le chanteur actuel ;
* les scores ;
* un message d’attente.

Ils ne doivent pas voir :

* les paroles ;
* les airs proposés ;
* le contenu privé du tour.

## Vocal WebRTC

Le vocal utilise WebRTC.

Socket.IO sert uniquement à la signalisation :

* offer ;
* answer ;
* ice-candidate ;
* voice:start ;
* voice:stop.

Règles :

* un seul micro actif à la fois ;
* seul le chanteur actuel peut activer son micro ;
* les autres joueurs écoutent uniquement ;
* le vocal doit être limité à la room actuelle ;
* ne jamais envoyer de signal vocal à un joueur hors de la room.

Nettoyer le vocal quand :

* le tour change ;
* la partie se termine ;
* le chanteur quitte ;
* l’utilisateur quitte la page.

Le bouton “Écouter le chanteur” ne doit pas exister si l’écoute automatique fonctionne.

Quand le chanteur active son micro, les autres joueurs doivent l’entendre automatiquement.

Attention :
Le micro nécessite `localhost` ou HTTPS.

## HTTPS local

Le projet utilise HTTPS local pour tester le micro sur ordinateur ou téléphone.

Ne pas casser la logique HTTPS.

Ne pas modifier les certificats sans demande explicite.

Ne jamais commit les fichiers privés générés dans `certs/`.

Les fichiers privés de certificats ne doivent jamais être ajoutés à Git.

## Git spécifique au projet

Ne jamais commit :

* fichiers privés dans `certs/` ;
* certificats privés ;
* clés privées ;
* fichiers `.env` ;
* tokens ;
* secrets.

Avant un commit :

* vérifier `git status` ;
* vérifier `git diff` ;
* vérifier qu’aucun fichier sensible n’est inclus ;
* vérifier que le serveur démarre encore.

Messages de commit utiles pour ce projet :

* `fix: supprime le bouton écouter le chanteur`
* `fix: empêche les pseudos en doublon dans une room`
* `feat: inverse la logique des cartes de jeu`
* `feat: ajoute le vocal WebRTC`
* `fix: nettoie le vocal au changement de tour`
* `docs: documente le HTTPS local`

Ne jamais push sans mon accord.

## Contraintes

Ne pas casser :

* la création de room ;
* le join par code ;
* les rooms publiques ;
* les rooms privées ;
* la liste des joueurs ;
* le host ;
* le lancement de partie ;
* les tours ;
* le vocal WebRTC ;
* l’attribution des points ;
* le classement final ;
* HTTPS local.

Ne pas installer de dépendance sans confirmation.

Ne pas faire de gros refactoring non demandé.

Garder le code compréhensible pour un développeur junior/intermédiaire.

## Tests manuels importants

Après une modification importante, tester si possible :

1. Créer une room.
2. Rejoindre la room avec un deuxième joueur.
3. Vérifier la liste des joueurs.
4. Lancer la partie en tant que host.
5. Vérifier que seul le chanteur voit la carte privée.
6. Vérifier que les autres joueurs ne voient rien de privé.
7. Activer le micro côté chanteur.
8. Vérifier que les autres joueurs entendent.
9. Attribuer un point.
10. Vérifier que le score augmente pour le bon joueur.
11. Passer au tour suivant.
12. Vérifier que le vocal précédent est nettoyé.
13. Terminer la partie.
14. Vérifier le classement final.

## Fin de tâche

À la fin de chaque tâche :

* lister les fichiers modifiés ;
* résumer les changements ;
* indiquer les tests faits ;
* indiquer les tests à faire manuellement ;
* signaler les risques ou limites restantes.