# FAMILIAR pool — deploy anywhere that runs containers (Railway, Fly, Render…).
# State lives in /app/.world-state.json — mount a volume there to survive restarts.
FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build
ENV PORT=8080
EXPOSE 8080
CMD ["node", "--experimental-strip-types", "server/standalone.ts"]
