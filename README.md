# TYPEMASTER 3.1 — Friend Stage Race

## Run locally
1. Install Node.js LTS from https://nodejs.org/
2. Extract this folder and open it in VS Code.
3. In Terminal run:
   ```bash
   npm install
   npm run dev
   ```
4. Open the localhost URL printed by Vite.

## Compete with a friend
- Both players open the game on devices with internet access.
- On the home screen choose **FRIEND DUEL**.
- Player 1 selects **GENERATE UNIQUE ROOM CODE** and shares the six-character code.
- Player 2 enters that code and chooses **JOIN ROOM**.
- When both show connected, either player can launch **STAGES COMPETITION**.
- Both players play the Stages campaign on their own device. Live score / kills / stage progress are exchanged peer-to-peer; final results are sent when a run ends.

The room connection uses PeerJS/WebRTC and its public signalling service. No account or Firebase project is needed. Both players need internet access. Some restrictive school, office, or mobile networks may block peer-to-peer connections; retry on another network if connection fails. The room is temporary and closes when the host leaves or refreshes. This is a casual friend challenge, not a tamper-proof ranked competition.

## Notes
- Scores and personal leaderboard remain stored locally in the browser.
- Friend duel data is sent directly between connected browsers; no persistent online leaderboard is provided.
