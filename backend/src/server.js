require('dotenv').config();
const app = require('./app');
const connectDB = require('./config/db');

const PORT = process.env.PORT || 5000;

// Start server after connecting to database
const startServer = async () => {
  try {
    require('./utils/jwt').getTeamConfig();
    require('./modules/participantAuth/config').getConfig();

    // Connect to MongoDB
    const connection = await connectDB();
    const topology = await connection.connection.db.admin().command({ hello: 1 });
    if (!topology.setName && topology.msg !== 'isdbgrid') {
      throw new Error('Form işlemleri MongoDB replica set gerektirir. MONGO_URI yapılandırmasını kontrol edin.');
    }
    await Promise.all([
      require('./modules/participantAuth/models/Participant').init(),
      require('./modules/participantAuth/models/ParticipantOtp').init(),
      require('./models/FormResponse').init(),
      require('./models/VerificationToken').init(),
      require('./models/User').init()
    ]);
    try {
      const { converted } = await require('./utils/migrateContent').migrateContent();
      if (converted) console.log(`[migrate] ${converted} içerik yeni şekle çevrildi (orijinaller: contents_premigration).`);
    } catch (error) {
      // A failed migration only hides old posts; it must not keep the site down.
      console.error('[migrate] İçerik geçişi başarısız:', error.message);
    }
    await require('./services/eventPageService').ensureHackathonPage();
    await require('./modules/jury').init();

    const server = app.listen(PORT, () => {
      console.log('====================================================');
      console.log(` GDG On Campus Pamukkale University Backend API`);
      console.log(` Server running in ${process.env.NODE_ENV || 'development'} mode`);
      console.log(` Listening on port: ${PORT}`);
      console.log(` Base API URL: http://localhost:${PORT}/api/v1`);
      console.log('====================================================');
      // Maintenance was left on (e.g. after a reboot): bring the standalone page back.
      if (require('./services/maintenanceService').ensureServer()) console.log(' [Bakım] Bakım modu açık; bağımsız bakım sunucusu başlatıldı.');
      require('./services/bevySyncService').startScheduler();
    });

    // Graceful Shutdown on termination signals
    const shutdown = (signal) => {
      console.log(`\n[Server] Received ${signal}. Gracefully shutting down...`);
      const deadline = setTimeout(() => process.exit(1), 10000);
      deadline.unref();
      server.close(async () => {
        await require('mongoose').disconnect();
        clearTimeout(deadline);
        console.log('[Server] HTTP server closed.');
      });
    };

    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));

    // Handle Unhandled Promise Rejections
    process.on('unhandledRejection', (err) => {
      console.error('[Server Error] Unhandled Rejection:', err);
      server.close(() => process.exit(1));
    });
  } catch (error) {
    console.error('[Server Error] Failed to start server:', error.message);
    process.exit(1);
  }
};

startServer();

