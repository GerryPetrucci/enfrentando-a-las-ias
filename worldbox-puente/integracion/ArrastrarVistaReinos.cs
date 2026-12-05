// Arrastre exclusivo de la cabecera. Coordenadas del Canvas, sin tocar camara ni mundo.
using UnityEngine;
using UnityEngine.EventSystems;

namespace PuenteWorldBox
{
    public sealed class ArrastrarVistaReinos : MonoBehaviour, IBeginDragHandler, IDragHandler
    {
        public RectTransform Panel;
        public Canvas Canvas;
        private Vector2 ultimoTamano;
        public void OnBeginDrag(PointerEventData evento) { evento.Use(); }
        public void OnDrag(PointerEventData evento)
        {
            if (evento.button != PointerEventData.InputButton.Left) return;
            Panel.anchoredPosition += evento.delta / Canvas.scaleFactor;
            Ajustar(); evento.Use();
        }
        public void Ajustar()
        {
            if (Panel == null || Canvas == null) return;
            RectTransform padre = Panel.parent as RectTransform;
            if (padre == null) return;
            float izquierda = Mathf.Clamp(padre.rect.width + Panel.anchoredPosition.x, 8, Mathf.Max(8, padre.rect.width - Panel.rect.width - 8));
            float arriba = Mathf.Clamp(-Panel.anchoredPosition.y, 8, Mathf.Max(8, padre.rect.height - Panel.rect.height - 8));
            Panel.anchoredPosition = new Vector2(izquierda - padre.rect.width, -arriba);
        }
        private void LateUpdate()
        {
            RectTransform padre = Panel == null ? null : Panel.parent as RectTransform;
            if (padre != null && padre.rect.size != ultimoTamano) { ultimoTamano = padre.rect.size; Ajustar(); }
        }
    }
}
