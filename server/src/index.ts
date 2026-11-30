import './bootstrap-env.js'
import { createApp } from './app.js'
import { serverConfig } from './config.js'
import { schedulePendingXmlPeruSales } from './modules/sales/xmlperu-emission.service.js'

async function start() {
  const app = createApp()

  try {
    await app.listen({
      host: serverConfig.host,
      port: serverConfig.port,
    })
    const emissionWorker = setInterval(() => {
      void schedulePendingXmlPeruSales().catch((error: unknown) => {
        app.log.error({ err: error }, 'No se pudo procesar la cola de comprobantes XmlPeru')
      })
    }, 5_000)
    emissionWorker.unref()
  } catch (error) {
    app.log.error(error)
    process.exit(1)
  }
}

void start()
