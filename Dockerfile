# Online host: serves the game and runs the authoritative room server on one port.
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=8108
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server.mjs *.html ./
COPY assets assets
COPY data data
COPY js js
USER node
EXPOSE 8108
CMD ["node", "server.mjs"]
