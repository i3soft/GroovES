def React = require('react')
def Money = require('./Money.groovy').default
def h = React.&createElement
def prices = [Espresso: 25, Croissant: 28]

def order = { props ->
    def (cart, setCart) = React.useState([])
    def total = new Money(cart.sum { prices[it] } ?: 0)

    h('div', null,
        h('h2', null, "Total: ${total}"),
        prices.collect { name, price ->
            h('button', [key: name, onClick: { setCart { it + name } }], "${name} ${price}")
        })
}
