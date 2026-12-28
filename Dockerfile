FROM node:22-alpine
RUN apk add --no-cache iputils-ping
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY bin bin
COPY src src
ENV HOST=0.0.0.0 DATA_DIR=/data
RUN mkdir /data && chown node:node /data
VOLUME /data
USER node
EXPOSE 3300
CMD ["node", "bin/uptime-mamoru.js"]
