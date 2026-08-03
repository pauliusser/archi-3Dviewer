import Application from "./core/Application.js";
const canvas = document.getElementById("viewer");
const viewer = new Application({ project: "9fortas", canvas: canvas });
await viewer.init();
await viewer.loadProject(viewer.project);
viewer.start();

console.log(viewer);
