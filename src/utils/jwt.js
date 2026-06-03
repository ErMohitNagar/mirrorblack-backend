const jwt = require("jsonwebtoken");

const JWT_SECRET = process.env.JWT_SECRET;
const JWT_EXPIRES_IN = '7d';

const signToken = (userId) => {
    if (!JWT_SECRET) {
        throw new Error('JWT_SECRET is not defined in environment variables.');
    }

    return jwt.sign(
        {userId},
        JWT_SECRET,
        {expiresIn: JWT_EXPIRES_IN}
    )
}

const verifyToken = (token) => {
    if (!JWT_SECRET) {
        throw new Error('JWT_SECRET is not defined in environment variables.');
    }

    return jwt.verify(token, JWT_SECRET);
}

module.exports = { signToken, verifyToken };