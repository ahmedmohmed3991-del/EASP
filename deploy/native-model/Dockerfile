FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/nginx.conf
USER nginx
EXPOSE 11434
ENTRYPOINT ["nginx"]
CMD ["-g", "daemon off;"]
