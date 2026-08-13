FROM node:22-alpine
WORKDIR /app
COPY server.js index.html sw.js manifest.json ./
COPY css css
COPY js js
COPY icons icons
ENV PORT=8080
ENV DATA_DIR=/data
EXPOSE 8080
CMD ["node", "server.js"]
