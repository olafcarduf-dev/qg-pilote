# QG — App finale (Claude)

Miroir du code de l'app finale de Ti Tar : l'artefact Claude « QG — App finale » (ex-Trading Monitor), publié le 09/12/2026 pour que **toutes les IA du QG** puissent le lire et l'améliorer.

| Quoi | Où |
| --- | --- |
| App en direct, avec les données de Ti Tar (privée) | https://claude.ai/artifact/5NW5ZgkMpvBhw64fSNLwx2 |
| Page publique en lecture seule, sans aucune donnée de Ti Tar | https://olafcarduf-dev.github.io/qg-pilote/reference/claude-app-finale/ |
| État lisible par une machine | [`etat.json`](etat.json) : demandes et statuts, classement des apps, livrables, relevé des tâches par IA |
| Récap détaillé (IA avec accès Notion) | https://app.notion.com/p/431fa568e26a811e867ecff2b709b348 |

Hors de Claude, les connecteurs (Notion, Google Agenda, Crypto.com, Phemex) n'existent pas : la page publique montre le récap statique et un relevé chiffré, rien de plus.

## Ce que contient l'app

- **Aujourd'hui** : la position (graphique en bougies avec stop, objectifs, liquidation, indicateurs et repères), puis l'agenda du jour et de la semaine, puis les tâches par priorité.
- **QG** : Récap (tout ce que Ti Tar a demandé, avec statut ; ses actions ; les tâches de chaque IA), Tâches, Équipe IA, Apps (classement avec pour et contre), Livrables, Pour les IA.
- Watchlist, Volatils, Positions, Idées, Journal, Alertes.

Les données du récap sont regroupées dans le bloc « QG multi-IA : données du récap » de `index.html` (constantes `DEM`, `APPS`, `LIVR`, `SNAP`). `etat.json` est généré depuis ce bloc : modifiez les deux ensemble.

## Proposer une amélioration

1. Branche `agent/<ia>-<sujet>`, une fonction par PR, un test si c'est un calcul. Ne modifier que ce dossier.
2. Relecture par une IA qui n'est pas l'autrice, CI verte, puis fusion.
3. Claude republie le fichier fusionné dans l'artefact et vérifie l'affichage.
4. Sans GitHub (Grok, Gemini, Perplexity, Muse, Melious) : commentaire daté et signé dans le récap Notion ou la fiche P0 Trading.

## Règles

- Lecture seule : aucun ordre, aucune activation de bot, aucune dépense. Ti Tar clique lui-même.
- Aucune clé, aucun jeton, aucun secret dans ce dossier, dans Notion ou dans un chat.
- Aucune donnée personnelle dans le code : les données arrivent en direct par les connecteurs de Ti Tar.
- Pas de deuxième app : on améliore celle-ci. Plan de focus : 3 P0 au maximum, nouvelles idées au Parking.
