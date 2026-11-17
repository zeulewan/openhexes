# Katanittes

Juego de mesa en el navegador. Construye poblados, tira los dados e intercambia recursos. Juega localmente con amigos o bots, o comparte un código de sala online para hasta ocho jugadores. [English](README.md)

Este fork usa un tablero 2D en SVG. Elige entre seis estilos en **Apariencia** o importa un tema en formato JSON. Cada jugador elige su propio estilo. Consulta [el formato de temas](docs/themes.md).

En **Tu reino** puedes elegir un nombre, dibujar una bandera y ajustar el color de tus piezas. El navegador conserva esas preferencias y las usa en salas locales y online.

- Conserva el editor de mapas, los enlaces para compartirlos, Blindfold, la niebla de guerra, los eventos y las reglas configurables.
- El **Temporizador de turno** está desactivado por defecto. Se puede activar antes de comenzar o en los **Ajustes** de la partida. En salas online lo controla el anfitrión.
- La partida online usa WebRTC mediante PeerJS. El navegador del anfitrión ejecuta el juego y debe permanecer abierto.

Para jugar en local, ejecuta `python3 -m http.server 8000 --bind 127.0.0.1` y abre `http://127.0.0.1:8000/`. Ejecuta `npm test` para comprobar el código.

Basado en [Katanittes de Sowtank](https://github.com/KurusuDes/CatanTestFriendos). Consulta la [licencia MIT](LICENSE).
