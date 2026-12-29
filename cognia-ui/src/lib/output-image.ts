export const imageLimit = 16 * 1024 * 1024
export const imagesPerCall = 16
export const isOutputImage = (name: string) => /\.(?:png|jpe?g|webp|gif|bmp|avif|svg)$/i.test(name)
