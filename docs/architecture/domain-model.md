# Modelo conceptual

Qué cosas existen en Histograph y cómo se relacionan, sin hablar de tablas. Mario lo aprobó el 27 de diciembre de 2026, y el porqué está en el [ADR 0014](../adr/0014-own-data-model.md). Se programa por partes, y lo que ya hay se describe en el [modelo de datos](data-model.md). El diagrama con las propiedades de cada pieza está en [data-model.html](data-model.html).

El centro es una capa de territorios, con estados y regiones. Todo lo demás se vincula a ellos durante unos años.

```mermaid
flowchart RL
  subgraph mapa["En el mapa"]
    estado["Estado<br/>con etapas"]
    region["Región"]
    lugar["Lugar"]
    nombre["Topónimo o etnónimo"]
    ruta["Ruta"]
    suceso["Suceso"]
    guerra["Guerra<br/>con bandos"]
    campana["Campaña"]
  end
  subgraph pantalla["En otra pantalla"]
    cargo["Cargo"]
    persona["Persona"]
    casa["Casa"]
    dinastia["Dinastía"]
  end
  region -->|vinculada a| estado
  region -->|dentro de| region
  estado -->|da lugar a| estado
  region -->|da lugar a| estado
  lugar -->|pertenece a| estado
  lugar -->|pertenece a| region
  nombre -->|lo usaba| estado
  ruta -->|asociada a| estado
  suceso -->|ocurre en| lugar
  suceso -->|parte de| guerra
  suceso -->|parte de| campana
  campana -->|parte de| guerra
  guerra -->|parte de| guerra
  guerra -->|enfrenta a| estado
  cargo -->|gobierna| estado
  cargo -->|gobierna| region
  persona -->|ocupa| cargo
  persona -->|miembro de| casa
  persona -->|miembro de| dinastia
  dinastia -->|gobierna| estado
```

El nombre, las fronteras y los vínculos no son datos fijos. Cada uno vale durante unos años y lleva su fuente y su certeza.

## Estados

Un estado tiene un inicio y un final. Sus fronteras cambian entre los dos, y con todas ellas se hace una única animación. El botón «Ver su evolución» de la ficha la reproduce, con el resto del mapa atenuado. Cada frontera se ve entre medio segundo y dos y medio, toda la historia dura 45 segundos como mucho, y los años sin fronteras se saltan.

- Una **cultura arqueológica**, como El Argar, es un estado con esa etiqueta: su nombre y sus fronteras salen de sus restos.
- Un cambio de dinastía o de régimen no crea otro estado: cambia quién gobierna, o empieza otra etapa.
- Una **etapa** es un nombre con años y fuente. No tiene fronteras propias, puede contener otras y no se solapa con las de su nivel. Roma tiene Monarquía, República e Imperio, y el Imperio, Principado y Dominado.
- Si un estado se parte o renace, manda la tradición historiográfica. Si lo trata como uno solo, son etapas, como los reinos Antiguo, Medio y Nuevo de Egipto. Si no, son estados distintos unidos con «da lugar a», como Roma y el Imperio bizantino, o los Han y los Tang.

## Regiones

Una región tiene su propio inicio, su final y sus fronteras, y conserva su historia cuando cambia de estado. Lo son las satrapías aqueménidas, o los condados de Blois, Anjou y Tolosa.

- Su vínculo con un estado tiene años y clase: parte del estado, vasallaje o control de hecho. Puede no tener ninguno durante un tiempo.
- Puede estar dentro de otra región.
- Lo que el rey gobierna directamente, como el dominio real de Francia, es una región más.
- Si se convierte en estado, son dos entidades unidas con «da lugar a», y la región conserva los vínculos que tuvo antes. Es el caso del Condado de Portugal, que dependió de León.
- Si depende de dos estados, se guardan los dos vínculos. El mapa usa el color de quien la controla de hecho o, si nadie más la controla, el de aquel del que es parte o vasalla. La ficha los muestra todos.
- Al cambiar de estado, el panel calcula las fronteras nuevas de los dos estados, y el editor las acepta o las corrige. Si después no coinciden, avisa.

## Otras capas del mapa

Estados y regiones comparten la capa principal. Las demás se encienden y se apagan desde el mapa, y solo se cargan cuando están encendidas. Hoy son las ciudades, los yacimientos, las zonas en disputa y el relieve, que empiezan encendidas, y los topónimos, los etnónimos, los ríos, las seis clases de rutas, cada una con su capa, y las guerras con sus sucesos, que empiezan apagados para no llenar el mapa. La dirección de la página guarda lo que cambia, como en `?without=cities,relief&with=toponyms`.

| Pieza | Qué tiene | Con qué se vincula |
| --- | --- | --- |
| Lugar | Un punto, un tipo, inicio y fin. Hoy es una ciudad o un yacimiento, cada uno en su capa. Más adelante, también un castillo o un templo | Un estado, una región o los dos. El vínculo puede cambiar o terminar |
| Topónimo | Un nombre en un punto aproximado, inicio y fin. Sin fronteras ni evolución | El estado que usaba ese nombre y, si se sabe, el lugar o la región a que se refiere |
| Etnónimo | Lo mismo que un topónimo, pero nombra a un pueblo | Igual que un topónimo |
| Ruta | Una clase principal, otras secundarias, un subtipo y uno o varios tramos con sus años. Las clases son comercial, militar, de exploración, migratoria, cultural y de transporte. Cada tramo dice por dónde va, cuánto se sabe de su trazado, su sentido y su importancia. Puede estar en uso durante unos años o ser un recorrido que avanza, con las fechas de cada tramo. Sus tramos forman etapas o ramales, y tiene paradas en orden, mercancías con su sentido y cifras con su fuente. Una migración tiene sus causas. Los ríos se guardan igual, pero no son rutas | Uno o varios participantes con su papel, que son estados o solo un nombre, salvo un río, que puede no tener ninguno. Sus paradas, con ciudades o yacimientos. Otra ruta mayor de la que es parte, y una guerra si es militar |
| Suceso | Lugar, fecha tan exacta como la fuente, resultado y participantes con papeles distintos | Los que participan. Una guerra, un asedio o una campaña. Puede causar un vínculo, como un tratado que inicia una alianza |
| Guerra | Un tipo, inicio, final, resultado y al menos dos bandos | Los miembros de cada bando, con sus fechas, y una guerra mayor |
| Campaña | Inicio, final, quién la dirigió, resultado y los movimientos de un ejército | Una guerra, un solo bando y varias batallas |

## Recursos de una ficha

La ficha ampliada de un estado, una región, una ciudad o un yacimiento reúne lo que hay para ver o leer sobre él, en secciones: vídeos, artículos, monografías y reconstrucciones 3D. Una sección vacía no se muestra, y más adelante puede haber otras. Un mismo recurso puede salir en varias fichas y tratar solo de unos años.

## Guerras y campañas

Mario aprobó este reparto el 28 de diciembre de 2026.

- Una **guerra** puede contener otras: la segunda guerra púnica es parte de las guerras púnicas.
- Cada **bando** tiene sus miembros, que pueden entrar tarde, salir antes o cambiar de bando, como Italia en 1943.
- Una **campaña** es de un solo bando y sigue a un ejército. La respuesta del rival es otra campaña. Se compone de movimientos, cada uno con su trazado, sus fechas y su fuente.
- Una **batalla** es terrestre, marítima, aérea o un bombardeo, o varias cosas a la vez, como un desembarco. Puede durar meses, y puede estar en varias campañas, porque suele ser donde se cruzan.
- Un **asedio** tiene inicio y final, y puede contener batallas y bombardeos.
- La evolución de una guerra se ve en el mapa con sus bandos resaltados, las batallas en su fecha y, si se conoce el avance de las tropas, flechas de cada bando. No se dibuja un frente: las fronteras son las de los estados.

## Personas, casas, dinastías y cargos

Se ven en otra pantalla, y sus fichas se enlazan con las del mapa.

- **Persona:** nacimiento, muerte, retrato, padres y uniones. Pertenece a una casa por nacimiento, matrimonio o adopción.
- **Casa:** puede tener ramas o fundar otra casa. Tiene escudos, que pueden cambiar, y afinidad con otras.
- **Cargo:** es de un estado o de una región, y dice cuántas personas pueden ocuparlo a la vez.
- **Mandato:** une a una persona con un cargo durante unos años, como titular, regente o pretendiente.
- **Dinastía:** un grupo de gobernantes que la historiografía reúne bajo un nombre, con sus años y su fuente. Se vincula a uno o varios estados. Sus miembros se eligen uno a uno, porque pueden ser de casas distintas, como los emperadores de la dinastía Antonina.

## Versiones que se contradicen

Se guardan todas, cada una con su fuente y su certeza, y una se marca como principal. El mapa dibuja la principal, y la ficha avisa de que hay otras.

## Qué se gestiona desde el panel

Todo lo anterior se resuelve editando entidades y vínculos, sin tocar el código.

| Caso | Qué hace el editor |
| --- | --- |
| Dividir la historia de un estado | Añade etapas con sus años, y unas dentro de otras |
| Unir estados que son uno solo | Los funde: el que queda recibe las fronteras y los vínculos, y los otros pasan a ser etapas |
| Corregir qué es cada cosa | Cambia una entidad de estado a región o al revés, y conserva sus fronteras |
| Una región cambia de estado | Cierra un vínculo, abre otro y revisa las fronteras que calcula el panel |
| Una región se convierte en estado | Crea el estado y lo une a la región con «da lugar a» |
| Dos estados sobre una región | Añade los dos vínculos en los mismos años, cada uno con su clase |
| Añadir un topónimo o un etnónimo | Pone el punto en el mapa, los años y el estado que usaba ese nombre |
| Añadir un vídeo, un artículo, una monografía o una reconstrucción 3D | Escribe sus datos y elige las fichas en las que sale |
| Trazar una ruta | Dibuja los tramos con sus años, o con sus fechas si avanza, y añade sus participantes, sus paradas, sus mercancías y sus cifras |
| Añadir una guerra | Pone sus fechas, sus bandos y quién estuvo en cada uno, y la une a otra mayor si es parte de ella |
| Trazar una campaña | Dibuja los movimientos de un ejército con sus fechas, y la une a su bando y a sus batallas |
| Añadir una batalla, un asedio o un tratado | Pone el punto en el mapa, la fecha que dé la fuente, quién participó y cómo acabó, y lo une a su guerra o a su asedio |
| Varios titulares o pretendientes | Añade un mandato por persona, con sus años y su condición |
| Una dinastía de varias casas | Crea la dinastía, la vincula a sus estados y añade a cada gobernante, sea de la casa que sea |
| Fuentes que se contradicen | Añade otra versión del dato y marca la principal |

Las religiones quedan fuera de este modelo. Se verán más adelante, quizá en otra parte de la aplicación.
