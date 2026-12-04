FROM node:24-alpine
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/server/package.json apps/server/package.json
COPY packages/shared/package.json packages/shared/package.json
RUN pnpm install --no-frozen-lockfile
COPY packages/shared packages/shared
COPY apps/server apps/server
COPY skills skills
COPY config config
RUN pnpm --filter @aether/server build
ENV NODE_ENV=production
EXPOSE 8787
CMD ["node","apps/server/dist/index.js"]
