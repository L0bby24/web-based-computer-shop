// Pictures of the counter items. A file is matched to an item by its name:
// "Pancit canton" uses items/pancit-canton.svg. To use a real photo, put
// items/pancit-canton.jpg there and delete the .svg.
const files = import.meta.glob<string>('./items/*.{svg,jpg,png,webp}', { eager: true, query: '?url', import: 'default' });
const pictures = new Map(Object.entries(files).map(([path, url]) => [path.replace(/^.*\/|\.\w+$/g, ''), url]));

export const pictureOf = (item: string) => pictures.get(item.split(',')[0].trim().toLowerCase().replaceAll(' ', '-'));
