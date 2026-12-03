// Tabla de rutas del servidor local. DEBE reflejar los eventos de infra/template.yaml.
// auth: true equivale al autorizador Cognito de API Gateway (exige token valido).
// Las rutas estaticas van antes que las parametrizadas (/admin/faqs/reorder antes de /admin/faqs/{id}).
const submissions = require("../submissions/handler");
const faqs = require("../faqs/handler");
const news = require("../news/handler");
const users = require("../users/handler");

module.exports = [
  { method: "GET", path: "/faqs", handler: faqs.listPublic },
  { method: "GET", path: "/news", handler: news.list },
  { method: "POST", path: "/submissions/business", handler: submissions.submitBusiness },
  { method: "POST", path: "/submissions/technical", handler: submissions.submitTechnical },

  { method: "GET", path: "/admin/faqs", handler: faqs.listAdmin, auth: true },
  { method: "POST", path: "/admin/faqs", handler: faqs.create, auth: true },
  { method: "PUT", path: "/admin/faqs/reorder", handler: faqs.reorder, auth: true },
  { method: "PUT", path: "/admin/faqs/{id}", handler: faqs.update, auth: true },
  { method: "DELETE", path: "/admin/faqs/{id}", handler: faqs.remove, auth: true },

  { method: "POST", path: "/admin/news", handler: news.create, auth: true },
  { method: "PUT", path: "/admin/news/{id}", handler: news.update, auth: true },
  { method: "DELETE", path: "/admin/news/{id}", handler: news.remove, auth: true },

  { method: "GET", path: "/admin/users", handler: users.list, auth: true },
  { method: "POST", path: "/admin/users", handler: users.create, auth: true },
  { method: "DELETE", path: "/admin/users/{username}", handler: users.remove, auth: true },
  { method: "PUT", path: "/admin/users/{username}/status", handler: users.setStatus, auth: true },
  { method: "POST", path: "/admin/users/{username}/resend", handler: users.resend, auth: true },

  { method: "GET", path: "/admin/submissions", handler: submissions.listSubmissions, auth: true },
  { method: "GET", path: "/admin/submissions/{id}", handler: submissions.getSubmission, auth: true },
  { method: "GET", path: "/admin/submissions/{id}/download", handler: submissions.getDownloadUrl, auth: true }
];
