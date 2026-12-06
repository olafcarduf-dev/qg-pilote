# Trading Monitor — version publique

Lien final de l'appli : <https://olafcarduf-dev.github.io/qg-pilote/reference/trading-monitor/>

Appli web statique mono-fichier (`index.html`), servie par GitHub Pages depuis
ce dépôt public. **Aucune donnée personnelle** : prix issus de l'API publique
Phemex (ou mode démo hors ligne), positions et réglages stockés uniquement dans
le `localStorage` du navigateur. Lecture seule : aucun ordre n'est jamais passé.

- Graphique avec **EMA 20 / EMA 50** et **RSI 14** ; suggestions SL/TP élargies
  (TP1 1,5 R / TP2 3 R / TP3 5 R, structure 20 et 50 bougies, stop 2 ATR).

## Source et boucle d'amélioration multi-IA

La source de vérité est `sites/trading-monitor/index.html` dans le dépôt privé
`olafcarduf-dev/qg-multiagents` ; cette copie `reference/` y est synchronisée
après chaque fusion validée. Les améliorations proposées par les autres IA
(ChatGPT, Claude, Codex, Vibe) passent par les PR de ce dépôt, examinées via
l'orchestrateur QG (`python -m qg review`) avec validation humaine avant
fusion.
