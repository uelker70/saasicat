import 'reflect-metadata';
import { API_PREFIX, createApp } from './create-app';

async function bootstrap(): Promise<void> {
    const app = await createApp();

    const port = Number(process.env.PORT ?? 3000);
    await app.listen(port);
    console.log(`notesapp example listening on http://localhost:${port}/${API_PREFIX}`);
}

void bootstrap();
