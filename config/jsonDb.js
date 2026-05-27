const fs = require("fs");
const path = require("path");

const DB_PATH = path.join(__dirname, "..", "data", "db.json");

// Ensure data folder exists
if (!fs.existsSync(path.dirname(DB_PATH))) {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
}

// Initialize db.json if not present
if (!fs.existsSync(DB_PATH)) {
  fs.writeFileSync(DB_PATH, JSON.stringify({
    users: [],
    donations: [],
    requests: [],
    notifications: [],
    achievements: []
  }, null, 2), "utf8");
}

function readData() {
  try {
    const data = fs.readFileSync(DB_PATH, "utf8");
    return JSON.parse(data);
  } catch (err) {
    console.error("Error reading JSON db:", err);
    return { users: [], donations: [], requests: [], notifications: [], achievements: [] };
  }
}

function writeData(data) {
  try {
    fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2), "utf8");
  } catch (err) {
    console.error("Error writing JSON db:", err);
  }
}

class QueryChain {
  constructor(results, modelClass) {
    this.results = results || [];
    this.modelClass = modelClass;
    this._sortField = null;
    this._sortOrder = 1; // 1 = asc, -1 = desc
    this._limitVal = null;
    this._skipVal = null;
  }

  sort(sortObj) {
    if (typeof sortObj === "string") {
      if (sortObj.startsWith("-")) {
        this._sortField = sortObj.substring(1);
        this._sortOrder = -1;
      } else {
        this._sortField = sortObj;
        this._sortOrder = 1;
      }
    } else if (sortObj && typeof sortObj === "object") {
      const keys = Object.keys(sortObj);
      if (keys.length > 0) {
        this._sortField = keys[0];
        this._sortOrder = sortObj[keys[0]] === -1 || sortObj[keys[0]] === "desc" ? -1 : 1;
      }
    }
    return this;
  }

  limit(limitVal) {
    this._limitVal = parseInt(limitVal);
    return this;
  }

  skip(skipVal) {
    this._skipVal = parseInt(skipVal);
    return this;
  }

  populate() {
    // Simulated populate
    return this;
  }

  async exec() {
    let list = [...this.results];

    // Sort
    if (this._sortField) {
      list.sort((a, b) => {
        let valA = a[this._sortField];
        let valB = b[this._sortField];
        if (valA instanceof Date) valA = valA.getTime();
        if (valB instanceof Date) valB = valB.getTime();

        if (valA < valB) return -1 * this._sortOrder;
        if (valA > valB) return 1 * this._sortOrder;
        return 0;
      });
    }

    // Skip
    if (this._skipVal) {
      list = list.slice(this._skipVal);
    }

    // Limit
    if (this._limitVal !== null && this._limitVal !== undefined) {
      list = list.slice(0, this._limitVal);
    }

    // Wrap objects in Model instances so save() and other methods are available
    return list.map(item => new this.modelClass(item));
  }

  then(resolve, reject) {
    this.exec().then(resolve, reject);
  }
}

class JsonModel {
  constructor(data = {}) {
    Object.assign(this, data);
    if (!this._id) {
      this._id = Math.random().toString(36).substring(2, 11) + Math.random().toString(36).substring(2, 11);
    }
    if (!this.createdAt) this.createdAt = new Date().toISOString();
    if (!this.updatedAt) this.updatedAt = new Date().toISOString();
  }

  static getCollectionName() {
    return this.name.toLowerCase() + "s";
  }

  static getCollection() {
    const db = readData();
    const colName = this.getCollectionName();
    if (!db[colName]) {
      db[colName] = [];
      writeData(db);
    }
    return db[colName];
  }

  static saveCollection(list) {
    const db = readData();
    const colName = this.getCollectionName();
    db[colName] = list;
    writeData(db);
  }

  static filterResults(list, filter) {
    if (!filter || Object.keys(filter).length === 0) return list;
    return list.filter(item => {
      for (const [key, value] of Object.entries(filter)) {
        if (value && typeof value === "object" && !Array.isArray(value)) {
          // Handle simple operators
          if (value.$ne !== undefined && item[key] === value.$ne) return false;
          if (value.$in !== undefined && !value.$in.includes(item[key])) return false;
          if (value.$gte !== undefined && item[key] < value.$gte) return false;
          if (value.$lte !== undefined && item[key] > value.$lte) return false;
        } else {
          // Normal matching
          if (item[key] !== value) return false;
        }
      }
      return true;
    });
  }

  static find(filter = {}) {
    const list = this.getCollection();
    const filtered = this.filterResults(list, filter);
    return new QueryChain(filtered, this);
  }

  static async findOne(filter = {}) {
    const list = this.getCollection();
    const filtered = this.filterResults(list, filter);
    if (filtered.length === 0) return null;
    return new this(filtered[0]);
  }

  static async findById(id) {
    if (!id) return null;
    const list = this.getCollection();
    const found = list.find(item => item._id === id.toString());
    if (!found) return null;
    return new this(found);
  }

  static async findByIdAndUpdate(id, update, options = { new: true }) {
    const list = this.getCollection();
    const index = list.findIndex(item => item._id === id.toString());
    if (index === -1) return null;

    const current = list[index];
    const updated = { ...current, ...update, updatedAt: new Date().toISOString() };
    list[index] = updated;
    this.saveCollection(list);
    return new this(updated);
  }

  static async countDocuments(filter = {}) {
    const list = this.getCollection();
    const filtered = this.filterResults(list, filter);
    return filtered.length;
  }

  static async create(data) {
    const item = new this(data);
    const list = this.getCollection();
    list.push(JSON.parse(JSON.stringify(item)));
    this.saveCollection(list);
    return item;
  }

  static async updateOne(filter, update) {
    const list = this.getCollection();
    const filtered = this.filterResults(list, filter);
    if (filtered.length === 0) return { n: 0, nModified: 0 };
    const index = list.findIndex(item => item._id === filtered[0]._id);
    list[index] = { ...list[index], ...update, updatedAt: new Date().toISOString() };
    this.saveCollection(list);
    return { n: 1, nModified: 1 };
  }

  static async deleteMany(filter = {}) {
    const list = this.getCollection();
    const keep = list.filter(item => {
      // invert match
      for (const [key, value] of Object.entries(filter)) {
        if (item[key] === value) return false;
      }
      return true;
    });
    const deletedCount = list.length - keep.length;
    this.saveCollection(keep);
    return { deletedCount };
  }

  async save() {
    const colName = this.constructor.getCollectionName();
    const db = readData();
    if (!db[colName]) db[colName] = [];
    const list = db[colName];

    this.updatedAt = new Date().toISOString();
    const index = list.findIndex(item => item._id === this._id);

    if (index === -1) {
      list.push(JSON.parse(JSON.stringify(this)));
    } else {
      list[index] = JSON.parse(JSON.stringify(this));
    }
    db[colName] = list;
    writeData(db);
    return this;
  }
}

class User extends JsonModel {
  static getCollectionName() { return "users"; }
}

class Donation extends JsonModel {
  static getCollectionName() { return "donations"; }
}

class Request extends JsonModel {
  static getCollectionName() { return "requests"; }
}

class Notification extends JsonModel {
  static getCollectionName() { return "notifications"; }
}

class Achievement extends JsonModel {
  static getCollectionName() { return "achievements"; }
}

module.exports = {
  User,
  Donation,
  Request,
  Notification,
  Achievement
};
