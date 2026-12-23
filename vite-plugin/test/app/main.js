import { createApp } from 'vue'
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import Todo from './Todo.vue'
import Order, { prices } from './Order.groovy'

createApp(Todo).mount('#vue')
createRoot(document.getElementById('react')).render(createElement(Order))
window.prices = prices
