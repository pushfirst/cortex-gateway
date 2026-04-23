FROM node:22-slim AS deps

WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install

FROM node:22-slim AS build

WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json tsconfig.json tsconfig.build.json nest-cli.json ./
COPY src ./src
RUN npm run build

FROM node:22-slim AS runtime

ENV NODE_ENV=production
WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm install --omit=dev
COPY --from=build /app/dist ./dist
COPY config ./config
COPY docs ./docs

EXPOSE 8080

CMD ["node", "dist/main.js"]
