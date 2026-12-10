FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY server.mjs ./
COPY public ./public
USER node
ENV PORT=8080 NODE_ENV=production PUBLIC_MODE=1
EXPOSE 8080
CMD ["node", "server.mjs"]
