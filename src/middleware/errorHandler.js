const errorHandler = (err, req, res, next) => {
    console.error(`[ERROR] ${err.message}`)

    if (process.env.NODE_ENV === 'development') {
        console.error(err.stack);
    }

    // Prisma Know Errors
    if (err.code === 'P2002') {
        return res.status(409).json({
            error: 'A record with this value already exists',
        })
    }

    if (err.code === 'P2025') {
        return res.status(404).json({
            error: 'Record not found.'
        })
    }

    // JWT errors (fallback)
    if (err.name === 'JsonWebTokenError') {
        return res.status(401).json({ error: 'Invalid token' })
    }

    if (err.name === 'TokenExpiredError') {
        return res.status(401).json({ error: 'Token expired' })
    }

    // Default
    res.status(err.status || 500).json({
        error: err.message || 'Internal Server Error',
        ...(process.env.NODE_ENV === 'development' && { stack: err.stack }),
    })
}


module.exports = {errorHandler}