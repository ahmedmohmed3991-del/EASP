// Runs only for a fresh production database volume. No administrative role for the API.
const appPassword = process.env.MONGO_APP_PASSWORD;
if (!appPassword || !/^[a-f\d]{64}$/i.test(appPassword)) throw new Error('Configure a generated application database password');
db.getSiblingDB('easp_production').createUser({ user: 'easp_app', pwd: appPassword,
  roles: [{ role: 'readWrite', db: 'easp_production' }] });
