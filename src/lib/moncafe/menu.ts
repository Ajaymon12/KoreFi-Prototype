// Mon' Cafe's menu as its sales are made up: name, category, price and how popular each item is. Shared by the
// sales sheets (scripts/moncafe-sheets.ts) and the Inventory agent (server/inventory), which turns the same day's
// sales into items sold so its forecast and the sheets agree.

export type MenuItem = { name: string; category: string; price: number; pop: number };

export const MENU: MenuItem[] = [
  ["Espresso", "Coffee", 3.25, 4],
  ["Americano", "Coffee", 3.75, 8],
  ["Latte", "Coffee", 4.75, 14],
  ["Oat latte", "Coffee", 5.25, 9],
  ["Cappuccino", "Coffee", 4.5, 8],
  ["Mocha", "Coffee", 5.25, 5],
  ["Chai latte", "Tea", 4.95, 5],
  ["Matcha latte", "Tea", 5.5, 5],
  ["Earl Grey", "Tea", 3.25, 2],
  ["Iced latte", "Cold drinks", 5.25, 8],
  ["Cold brew", "Cold drinks", 4.75, 6],
  ["Fresh orange juice", "Cold drinks", 4.5, 3],
  ["Sparkling water", "Cold drinks", 2.75, 2],
  ["Butter croissant", "Bakery", 3.75, 9],
  ["Almond croissant", "Bakery", 4.5, 6],
  ["Pain au chocolat", "Bakery", 4.25, 5],
  ["Blueberry muffin", "Bakery", 3.75, 4],
  ["Cinnamon roll", "Bakery", 4.25, 4],
  ["Chocolate chip cookie", "Bakery", 2.95, 4],
  ["Avocado toast", "Breakfast", 9.5, 6],
  ["Breakfast burrito", "Breakfast", 9.95, 6],
  ["Egg & cheese croissant", "Breakfast", 7.95, 6],
  ["Yogurt parfait", "Breakfast", 6.5, 3],
  ["Turkey pesto panini", "Sandwiches", 11.5, 5],
  ["Caprese sandwich", "Sandwiches", 10.5, 4],
  ["Chicken club", "Sandwiches", 12.25, 4],
  ["Kale Caesar", "Salads", 10.95, 3],
  ["Quinoa bowl", "Salads", 11.95, 3],
].map(([name, category, price, pop]) => ({ name, category, price, pop }) as MenuItem);
