import Drawing from 'dxf-writer';

import Handle from 'dxf-writer/src/Handle.js';
import Table from 'dxf-writer/src/Table.js';
import BlockRecord from 'dxf-writer/src/BlockRecord.js';

let writeEntities, writeDocument;
export function registerDxfCore(write, document) { writeEntities=write; writeDocument=document; }

function entity(shape) {
  const handle=shape.handle;
  const type=shape.subclassMarkers.at(-1);
  if(type==='AcDbLine') return {kind:'Line',handle,start:[String(shape.x1),String(shape.y1)],end:[String(shape.x2),String(shape.y2)]};
  if(type==='AcDbPolyline') return {kind:'Polyline',handle,closed:Boolean(shape.closed),
    widths:shape.startWidth!==0 || shape.endWidth!==0 ? [String(shape.startWidth),String(shape.endWidth)] : undefined,
    points:shape.points.map(([x,y,bulge])=>bulge===undefined?[String(x),String(y)]:[String(x),String(y),String(bulge)])};
  if(type==='AcDbText') return {kind:'Text',handle,at:[String(shape.x),String(shape.y)],
    height:String(shape.height),rotation:String(shape.rotation),value:String(shape.value),
    horizontal:shape.hAlign,vertical:shape.vAlign};
  return null;
}

// Retain dxf-writer's document tables and handle allocation. Each layer emits
// its model-space entities as one ordered group into the same tag stream.
export default class WorkshopDrawing extends Drawing {
  toDxfString() {
    if (!writeDocument) return super.toDxfString();
    const blocks = Object.values(this.blocks);
    const blockRecords = new Table('BLOCK_RECORD');
    for (const block of blocks) blockRecords.add(new BlockRecord(block.name));
    const tables = [this._ltypeTable(), this._layerTable(), ...Object.values(this.tables), blockRecords];
    // These library objects own the existing handles and table attributes.
    const tags = objects => {
      const pairs = [];
      const sink = {
        push(code, value) { pairs.push([code, String(value)]); },
        point(x,y,z=0) { this.push(10,x); this.push(20,y); this.push(30,z); }
      };
      for (const object of objects) object.tags(sink);
      return pairs;
    };
    const headers = [['HANDSEED', [[5, Handle.peek()]]], ...Object.entries(this.headers)
      .map(([name, pairs]) => [name, pairs.map(([code,value]) => [code,String(value)])])];
    const layers = Object.values(this.layers).map(layer => ({
      name:layer.name, owner:this.modelSpace.handle, shapes:layer.shapes.map(entity)
    }));
    return writeDocument(JSON.stringify({headers,tables:tags(tables),blocks:tags(blocks),
      objects:tags([this.dictionary]),layers}));
  }

  addLayer(name,colorNumber,lineTypeName) {
    super.addLayer(name,colorNumber,lineTypeName);
    const layer=this.layers[name], original=layer.shapesTags;
    layer.shapesTags=function(space,manager) {
      if(!writeEntities || !this.shapes.length) return original.call(this,space,manager);
      const shapes=this.shapes.map(entity);
      if(shapes.some(shape=>!shape)) return original.call(this,space,manager);
      for(const shape of this.shapes) shape.ownerObjectHandle=space.handle;
      manager.lines.push(writeEntities(JSON.stringify({name:this.name,owner:space.handle,shapes})));
    };
    return this;
  }
}
