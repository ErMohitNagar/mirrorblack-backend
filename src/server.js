require('dotenv').config();
const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const compression = require('compression');
const hpp = require('hpp');
const prisma = require('./config/database');
const { errorHandler } = require('./middleware/errorHandler');

const app = express()
const PORT = process.env.PORT || 5000;

// for secure HTTP headers
app.use(helmet())

// to Compress all responses
app.use(compression())

// To Prevent HTTP parameter pollution
app.use(hpp())

// Global rate limiter - all routes
const globalLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 50, // 50 requests per window
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        error: 'Too many requests. Please try again later',
    }
})
app.use(globalLimiter)

// Strict rate-limiter - for auth routes  only
const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        error: 'Too many authentication attempts. Please try again later',
    }
})

// parse JSON BODIES - 10kb limit to prevent large payload attacks
app.use(express.json({ limit: '10kb' }))

app.use(cors({
    origin: process.env.CLIENT_URL || 'http://localhost:5173',
    credentials: true
}))

app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));

app.get('/health', async (req, res) => {
    try {
        await prisma.$queryRaw`SELECT 1`
        res.json({
            status: 'ok',
            database: 'connected',
            environment: process.env.NODE_ENV,
            timestamp: new Date().toISOString()
        })
    } catch (err) {
        res.status(500).json({
            status: 'error',
            database: 'disconnected',
            error: err.message
        })
    }
})

app.use('/api/auth', authLimiter, require('./routes/auth.routes'))
app.use('/api/entries', require('./routes/entries.routes'))
app.use('/api/reflect', require('./routes/reflections.routes'))


app.use((req, res) => {
    res.status(404).json({ error: 'Route not found' })
})

app.use(errorHandler);

app.listen(PORT, () => {
    console.log(`MIRRORBLACK Backend is running on port ${PORT}...`);
    console.log(`Environment: ${process.env.NODE_ENV || 'development'}`);
})

process.on('SIGINT', async () => {
    await prisma.$disconnect()
    process.exit(0)
})

process.on('SIGTERM', async () => {
    await prisma.$disconnect()
    process.exit(0)
})