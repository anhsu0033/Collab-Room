import express from 'express';
import cors from 'cors';
import { greet } from '@collab-room/shared';
const app = express();
app.use(cors());
app.get('/health', (_req, res) => {
    res.json({ status: 'ok', message: greet('Backend') });
});
const port = process.env.PORT ? Number(process.env.PORT) : 3001;
app.listen(port, () => {
    // eslint-disable-next-line no-console
    console.log(`Backend listening on http://localhost:${port}`);
});
