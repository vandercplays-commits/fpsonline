FROM node:20-slim

WORKDIR /app

# instala deps do servidor
COPY server/package*.json ./server/
RUN cd server && npm ci --omit=dev

# copia o resto do projeto
COPY server ./server
COPY client ./client

ENV NODE_ENV=production
ENV PORT=3000

EXPOSE 3000

CMD ["node", "server/index.js"]