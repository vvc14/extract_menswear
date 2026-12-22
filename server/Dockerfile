# Production container for EXTRACT Premium Wear API (Google Cloud Run, AWS App Runner, Fly.io, etc.)
FROM node:22-alpine

# Install India timezone data so invoice dates and sequential numbers always follow IST
RUN apk add --no-cache tzdata

ENV NODE_ENV=production \
    TZ=Asia/Kolkata \
    PORT=8080

WORKDIR /app

# Install production dependencies only (leverages Docker layer caching)
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

# Copy API source code
COPY --chown=node:node . .

USER node

EXPOSE 8080

CMD ["node", "server.js"]
