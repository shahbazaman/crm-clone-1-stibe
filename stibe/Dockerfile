FROM node:22-alpine AS deps
WORKDIR /app/crm/api
COPY crm/api/package*.json ./
RUN npm ci --omit=dev

FROM node:22-alpine
WORKDIR /app
COPY --from=deps /app/crm/api/node_modules ./crm/api/node_modules
COPY database ./database
COPY crm/api ./crm/api
RUN chown -R node:node /app
WORKDIR /app/crm/api
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["sh", "-c", "npm run migrate && npm start"]
