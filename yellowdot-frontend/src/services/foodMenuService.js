import { api } from "./authService";

function qs(params) {
  const q = new URLSearchParams(
    Object.fromEntries(
      Object.entries(params).filter(([, v]) => v !== "" && v != null)
    )
  ).toString();
  return q ? `?${q}` : "";
}

const request = (path, options = {}) => {
  const { method = "GET", body } = options;
  const data = body ? JSON.parse(body) : undefined;
  return api({ method, url: path, data }).then(r => r.data);
};

const foodMenuService = {
  // GET /api/food-menu?date=&branch=
  getMenus: (params = {}) =>
    request(`/api/food-menu${qs(params)}`),

  // PUT /api/food-menu/:date/meal  { mealType, itemName, unitType }; no itemName removes it
  setMeal: (date, meal) =>
    request(`/api/food-menu/${encodeURIComponent(date)}/meal`, {
      method: "PUT",
      body:   JSON.stringify(meal),
    }),

  // POST /api/food-menu/copy  { days: [{ from, to }] }; fills only empty meals
  copyDays: (days) =>
    request("/api/food-menu/copy", {
      method: "POST",
      body:   JSON.stringify({ days }),
    }),

  // DELETE /api/food-menu/:date
  deleteMenu: (date) =>
    request(`/api/food-menu/${encodeURIComponent(date)}`, {
      method: "DELETE",
    }),
};

export default foodMenuService;
