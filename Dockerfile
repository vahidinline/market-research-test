FROM node:22-bookworm-slim AS build
WORKDIR /app
RUN npm install -g pnpm@11.12.0
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build

FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production PORT=3000
RUN npm install -g pnpm@11.12.0
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --prod --frozen-lockfile
COPY --from=build /app/dist ./dist
COPY server ./server
COPY src/utils ./src/utils
USER node
EXPOSE 3000
CMD ["node", "server/index.mjs"]
