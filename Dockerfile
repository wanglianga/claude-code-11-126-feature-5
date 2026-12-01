# syntax=docker/dockerfile:1
# 花边工坊 —— 多阶段构建：Node 构建静态站点，Nginx 提供离线可用的前端
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
# 使用 npmmirror 以加速在国内/受限网络下的安装
RUN npm config set registry https://registry.npmmirror.com \
    && npm ci --no-audit --no-fund
COPY . .
RUN npm run build

FROM nginx:1.27-alpine AS runtime
# 只托管静态资源；应用全部逻辑在浏览器内（IndexedDB），无需后端
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=3s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1/ || exit 1
CMD ["nginx", "-g", "daemon off;"]
