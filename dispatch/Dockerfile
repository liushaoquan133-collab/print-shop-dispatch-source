# 派单系统后端 —— 微信云托管镜像
# 零依赖 Node.js，直接运行
FROM node:20-alpine

WORKDIR /app

# 后端代码 + 管理后台页面
COPY server /app/server
COPY admin /app/admin

# 云托管环境：端口 80，数据写到 /data（控制台挂载文件存储）
ENV PORT=80
ENV DISPATCH_DATA_DIR=/data

EXPOSE 80

CMD ["node", "server/server.js"]
