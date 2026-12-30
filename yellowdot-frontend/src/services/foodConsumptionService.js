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

const foodConsumptionService = {
  getStudents: () => request("/students"),

  // GET /api/food-consumption?date=&class=
  getConsumption: (params = {}) =>
    request(`/api/food-consumption${qs(params)}`),

  // GET /api/food-consumption/allergies → { studentId: "peanuts" }
  getAllergies: () =>
    request("/api/food-consumption/allergies").then(r => r.allergies),

  // GET /api/food-consumption/present?date= → { studentIds } who came that day
  getPresent: (date) => request(`/api/food-consumption/present${qs({ date })}`),

  // POST /api/food-consumption
  saveConsumption: (data) =>
    request("/api/food-consumption", {
      method: "POST",
      body:   JSON.stringify(data),
    }),

  // DELETE /api/food-consumption?date=&studentId=&mealType=
  clearConsumption: ({ date, studentId, mealType }) =>
    request(`/api/food-consumption${qs({ date, studentId, mealType })}`, { method: "DELETE" }),

  // PUT /api/food-consumption  (same append-only upsert)
  updateConsumption: (data) =>
    request("/api/food-consumption", {
      method: "PUT",
      body:   JSON.stringify(data),
    }),
};

export default foodConsumptionService;
