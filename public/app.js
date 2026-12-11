let deferredPrompt;

// 1. Перехоплення PWA Prompt
window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
});

// 2. Логіка вітальної сторінки
document.getElementById('btn-start').addEventListener('click', async () => {
    // Запит дозволів
    try {
        await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
        await navigator.geolocation.getCurrentPosition(() => {});
    } catch (err) {
        console.warn('Дозволи обмежені:', err);
    }

    // Тригер встановлення для Android
    if (deferredPrompt) {
        deferredPrompt.prompt();
        const { outcome } = await deferredPrompt.userChoice;
        if (outcome === 'accepted') {
            console.log('Додаток встановлено');
        }
        deferredPrompt = null;
    }

    // Перехід в основний інтерфейс
    document.getElementById('welcome-screen').classList.add('hidden');
    document.getElementById('app-screen').classList.remove('hidden');
    
    // Збереження стану в localStorage, щоб не показувати знову
    localStorage.setItem('zykhyst_initialized', 'true');
});

// Перевірка при завантаженні (якщо вже запускали)
window.addEventListener('load', () => {
    if (localStorage.getItem('zykhyst_initialized') === 'true') {
        document.getElementById('welcome-screen').classList.add('hidden');
        document.getElementById('app-screen').classList.remove('hidden');
    }
});

// 3. Логіка меню
document.getElementById('open-menu').addEventListener('click', () => {
    document.getElementById('menu-overlay').classList.remove('hidden');
});

document.getElementById('close-menu').addEventListener('click', () => {
    document.getElementById('menu-overlay').classList.add('hidden');
});

// Функція оновлення та скидання кешу
document.getElementById('btn-update-app').addEventListener('click', async () => {
    if ('serviceWorker' in navigator) {
        // Очищення кешу браузера
        if (window.caches) {
            const cacheNames = await caches.keys();
            await Promise.all(cacheNames.map(name => caches.delete(name)));
        }

        // Зняття реєстрації Service Worker
        const registrations = await navigator.serviceWorker.getRegistrations();
        for (const registration of registrations) {
            await registration.unregister();
        }
    }
    
    // Примусове перезавантаження
    window.location.reload(true);
});
