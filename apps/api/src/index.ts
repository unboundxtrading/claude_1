import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { portfolioRouter } from './routes/portfolio';
import { connectionsRouter } from './routes/connections';
import { syncRouter } from './routes/sync';
import { tradeRouter } from './routes/trade';
import { uploadRouter } from './routes/upload';
import { startupsRouter } from './routes/startups';
import { walletsRouter } from './routes/wallets';
import { insightsRouter } from './routes/insights';
import { errorHandler } from './middleware/error';

const app = express();
const PORT = process.env.PORT || 3001;

// Middleware
app.use(helmet());
app.use(cors({
  origin: process.env.FRONTEND_URL || 'http://localhost:3000',
  credentials: true,
}));
app.use(express.json());

// Health check
app.get('/health', (_, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Routes
app.use('/api/portfolio', portfolioRouter);
app.use('/api/connections', connectionsRouter);
app.use('/api/sync', syncRouter);
app.use('/api/trade', tradeRouter);
app.use('/api/upload', uploadRouter);
app.use('/api/startups', startupsRouter);
app.use('/api/wallets', walletsRouter);
app.use('/api/insights', insightsRouter);

// Error handling
app.use(errorHandler);

app.listen(PORT, () => {
  console.log(`API server running on http://localhost:${PORT}`);
});

export default app;
