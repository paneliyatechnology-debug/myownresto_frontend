export async function brandImage() {
  const icon = new Image();
  icon.src='/myownresto.svg';
  await icon.decode().catch(()=>undefined);
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=96;
  if(icon.naturalWidth) canvas.getContext('2d')?.drawImage(icon,0,0,96,96);
  return icon.naturalWidth ? canvas : null;
}
