FROM nginx:stable-alpine
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
# Only the web page's own files. Your key never goes into the image.
COPY index.html style.css app.js chats.js markdown.js providers.js /usr/share/nginx/html/
COPY desktop/icon.ico desktop/side.js desktop/terminal.js /usr/share/nginx/html/desktop/
