import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import router from './app/router'
import '@/styles/legacy.css'
import '@/styles/app.css'

try {
  const saved = localStorage.getItem('hellochat_web_theme')
    || JSON.parse(localStorage.getItem('hellochat_local_v1') || '{}').theme
  document.documentElement.dataset.theme = saved === 'dark' ? 'dark' : 'light'
} catch {
  document.documentElement.dataset.theme = 'light'
}

createApp(App).use(createPinia()).use(router).mount('#app')
